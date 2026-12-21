using System.Net.NetworkInformation;

// Exactly one rate window per sampler. Wire timestamps are UTC, deltas use a monotonic clock.
internal sealed class RateWindow(TimeProvider clock)
{
    private (string Id, long Received, long Sent, long Timestamp)? baseline;

    public void Reset() => baseline = null;

    public (double Rx, double Tx, double Seconds) Update(string id, long received, long sent)
    {
        var previous = baseline;
        var timestamp = clock.GetTimestamp();
        baseline = (id, received, sent, timestamp);
        if (previous is not { } before || before.Id != id || before.Timestamp >= timestamp)
            return (0, 0, 0);

        var seconds = Math.Max(0.001, clock.GetElapsedTime(before.Timestamp, timestamp).TotalSeconds);
        double Rate(long delta) => Math.Round(Math.Max(0, delta) / seconds);
        return (Rate(received - before.Received), Rate(sent - before.Sent), seconds);
    }
}

internal sealed class StandardSampler(AdapterResolver resolver)
{
    private readonly PortActivityReader ports = new();
    private readonly RateWindow rates = new(TimeProvider.System);

    public MetricsPayload Read(EnhancedModeSnapshot enhanced)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        AdapterSelection? selection = null;
        try
        {
            selection = resolver.Resolve();
            if (selection == null)
            {
                rates.Reset();
                return MetricsPayload.Offline(now, "No active adapter", "standard", enhanced);
            }

            var adapter = selection.Adapter;
            var online = adapter.OperationalStatus == OperationalStatus.Up;
            var stats = adapter.GetIPv4Statistics();
            var received = stats.BytesReceived;
            var sent = stats.BytesSent;
            var (rx, tx, _) = rates.Update(adapter.Id, received, sent);
            if (!online) rates.Reset();
            return new MetricsPayload(now, adapter.Id, DisplayName(adapter), selection.IsPrimary,
                online ? rx : 0, online ? tx : 0, received, sent, Math.Max(0, adapter.Speed / 1_000_000),
                online ? "online" : "offline", "standard", online ? ports.ReadActivePorts(adapter) : [], enhanced);
        }
        catch (Exception e) when (e is NetworkInformationException or InvalidOperationException
                                    or NotSupportedException or UnauthorizedAccessException)
        {
            rates.Reset();
            var offline = MetricsPayload.Offline(now, "Adapter unavailable", "standard", enhanced);
            return offline with
            {
                AdapterId = selection?.Adapter.Id ?? string.Empty,
                DisplayName = selection == null ? offline.DisplayName : DisplayName(selection.Adapter),
                IsPrimary = selection?.IsPrimary ?? false,
                Status = $"offline:{e.GetType().Name}"
            };
        }
    }

    private static string DisplayName(NetworkInterface adapter) =>
        string.IsNullOrWhiteSpace(adapter.Name) ? adapter.Description : adapter.Name;
}
