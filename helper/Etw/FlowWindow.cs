using System.Net;

internal enum PacketDirection { Rx, Tx }

// The event thread owns the current window. A single sampling thread swaps
// it under the lock, then performs grouping and process lookups outside it.
internal sealed class FlowWindow(Func<int, string> processName)
{
    private readonly object gate = new();
    private Dictionary<PacketKey, Counts> pending = new();
    private readonly Dictionary<LocalFlow, long> lastSeen = new();
    private string? lastAdapter;

    public void Record(PacketKey key, PacketDirection direction, int size, long nowMs)
    {
        if (key.SourcePort is < 0 or > 65535 || key.DestinationPort is < 0 or > 65535) return;
        lock (gate)
        {
            if (!pending.TryGetValue(key, out var value)) pending[key] = value = new();
            value.LastMs = nowMs;
            if (direction == PacketDirection.Rx)
            {
                value.RxBytes += Math.Max(size, 0);
                value.RxPackets++;
            }
            else
            {
                value.TxBytes += Math.Max(size, 0);
                value.TxPackets++;
            }
        }
    }

    public MetricsPayload Collect(MetricsPayload standard, IReadOnlySet<IPAddress> addresses,
        double seconds, long nowMs)
    {
        if (!double.IsFinite(seconds) || seconds <= 0) throw new ArgumentOutOfRangeException(nameof(seconds));
        Dictionary<PacketKey, Counts> packets;
        lock (gate)
        {
            packets = pending;
            pending = new();
        }

        var enriched = standard with {
            DataSource = "etw", Enhanced = EnhancedModeSnapshot.Unavailable("collector mode", "etw")
        };
        if (standard.AdapterId != lastAdapter || standard.Status != "online") lastSeen.Clear();
        lastAdapter = standard.AdapterId;
        if (standard.Status != "online") return enriched with { ActivePorts = [] };

        var window = new Dictionary<LocalFlow, Counts>();
        foreach (var (pair, counts) in packets)
        {
            if (LocalFlow.Resolve(pair, addresses) is not { } key) continue;
            if (!window.TryGetValue(key, out var sum)) window[key] = sum = new();
            sum.Add(counts);
            lastSeen[key] = sum.LastMs;
        }

        // Never discard an unread window, even when the sample period is 5 s.
        foreach (var (key, seen) in lastSeen)
        {
            if (window.ContainsKey(key)) continue;
            if (nowMs - seen > 4000 || (addresses.Count > 0 &&
                !addresses.Contains(key.Local) && !addresses.Contains(key.Local.MapToIPv6())))
                lastSeen.Remove(key);
            else window[key] = new Counts { LastMs = seen };
        }

        var names = new Dictionary<int, string>();
        var byPort = new Dictionary<int, List<PortConnection>>();
        foreach (var (key, counts) in window)
        {
            if (!names.TryGetValue(key.Pid, out var name))
                names[key.Pid] = name = processName(key.Pid);
            if (!byPort.TryGetValue(key.LocalPort, out var connections))
                byPort[key.LocalPort] = connections = new();

            connections.Add(new PortConnection(
                key.Protocol, key.Pid, name, key.Local.ToString(), key.LocalPort,
                key.Remote.ToString(), key.RemotePort, nowMs - counts.LastMs > 900 ? "idle" : "active",
                Math.Round(counts.RxBytes / seconds), Math.Round(counts.TxBytes / seconds),
                Math.Round(counts.RxPackets / seconds, 2), Math.Round(counts.TxPackets / seconds, 2),
                Mean(counts.RxBytes, counts.RxPackets), Mean(counts.TxBytes, counts.TxPackets)));
        }

        var rows = standard.ActivePorts.ToDictionary(row => row.Port);
        foreach (var (port, flows) in byPort)
        {
            rows.TryGetValue(port, out var table);
            var rx = flows.Sum(flow => flow.RxBps);
            var tx = flows.Sum(flow => flow.TxBps);
            var rxPackets = flows.Sum(flow => flow.RxPps);
            var txPackets = flows.Sum(flow => flow.TxPps);
            rows[port] = new ActivePort(
                port, table?.TcpConnections ?? 0, table?.UdpEndpoints ?? 0,
                Math.Max(table?.ConnectionCount ?? 0, flows.Count), rx, tx,
                Math.Round(rxPackets, 2), Math.Round(txPackets, 2),
                Mean(rx, rxPackets), Mean(tx, txPackets),
                flows.OrderByDescending(flow => flow.RxBps + flow.TxBps)
                     .ThenByDescending(flow => flow.RxPps + flow.TxPps).ToArray());
        }
        return enriched with { ActivePorts = rows.Values.OrderBy(row => row.Port).ToArray() };
    }

    private static double Mean(double bytes, double packets) =>
        packets > 0 ? Math.Round(bytes / packets, 2) : 0;

    private sealed class Counts
    {
        public long RxBytes, TxBytes, RxPackets, TxPackets, LastMs;

        public void Add(Counts other)
        {
            RxBytes += other.RxBytes;
            TxBytes += other.TxBytes;
            RxPackets += other.RxPackets;
            TxPackets += other.TxPackets;
            LastMs = Math.Max(LastMs, other.LastMs);
        }
    }
}
