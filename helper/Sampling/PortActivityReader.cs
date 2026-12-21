using System.Net;
using System.Net.NetworkInformation;

internal sealed class PortActivityReader
{
    public IReadOnlyList<ActivePort> ReadActivePorts(NetworkInterface adapter) =>
        ReadActivePorts(GetAdapterAddresses(adapter));

    public IReadOnlyList<ActivePort> ReadActivePorts(IReadOnlySet<IPAddress> addresses)
    {
        var tcp = ReadTable("TCP", () => IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpConnections());
        var udp = ReadTable("UDP", () => IPGlobalProperties.GetIPGlobalProperties().GetActiveUdpListeners());
        return Aggregate(addresses, tcp.Select(c => (c.LocalEndPoint, c.State)), udp);
    }

    private static T[] ReadTable<T>(string name, Func<T[]> read)
    {
        try { return read(); }
        catch (Exception e) when (e is NetworkInformationException or InvalidOperationException
                                     or PlatformNotSupportedException or UnauthorizedAccessException)
        {
            Console.Error.WriteLine($"Failed to read {name} table: {e.Message}");
            return [];
        }
    }

    public static HashSet<IPAddress> GetAdapterAddresses(NetworkInterface adapter)
    {
        var entries = ReadTable("adapter", () => adapter.GetIPProperties().UnicastAddresses.ToArray());
        return entries.Select(a => a.Address).Where(a => !IPAddress.IsLoopback(a)).ToHashSet();
    }

    internal static IReadOnlyList<ActivePort> Aggregate(
        IReadOnlySet<IPAddress> addresses,
        IEnumerable<(IPEndPoint Local, TcpState State)> tcp,
        IEnumerable<IPEndPoint> udp)
    {
        var counts = new Dictionary<int, (int Tcp, int Udp)>();
        void Count(IPEndPoint endpoint, bool datagram)
        {
            var address = endpoint.Address;
            if (IPAddress.IsLoopback(address)) return;
            var allInterfaces = datagram && (address.Equals(IPAddress.Any) || address.Equals(IPAddress.IPv6Any));
            if (!allInterfaces && addresses.Count != 0 && !addresses.Contains(address)) return;

            var (t, u) = counts.GetValueOrDefault(endpoint.Port);
            counts[endpoint.Port] = datagram ? (t, u + 1) : (t + 1, u);
        }

        foreach (var (local, state) in tcp)
            if (state is TcpState.Established or TcpState.SynSent or TcpState.SynReceived or TcpState.CloseWait)
                Count(local, datagram: false);
        foreach (var local in udp)
            Count(local, datagram: true);

        return counts.OrderBy(entry => entry.Key).Select(entry =>
        {
            var (t, u) = entry.Value;
            return new ActivePort(entry.Key, t, u, t + u, 0, 0, 0, 0, 0, 0, []);
        }).ToArray();
    }
}
