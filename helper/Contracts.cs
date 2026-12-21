using System.Net.NetworkInformation;
using System.Text.Json;
using System.Text.Json.Serialization;

internal sealed record AdapterSelection(NetworkInterface Adapter, bool IsPrimary);

internal sealed record AdapterTotals(
    string AdapterId,
    long RxTotalBytes,
    long TxTotalBytes,
    DateTimeOffset Timestamp);

internal sealed record MetricsPayload(
    long TimestampMs,
    string AdapterId,
    string DisplayName,
    bool IsPrimary,
    double RxBps,
    double TxBps,
    long RxTotalBytes,
    long TxTotalBytes,
    long LinkSpeedMbps,
    string Status,
    string DataSource,
    IReadOnlyList<ActivePort> ActivePorts,
    EnhancedModeSnapshot Enhanced, int SampleIntervalMs = 100)
{
    public static MetricsPayload Offline(
        long timestampMs,
        string displayName,
        string dataSource = "standard",
        EnhancedModeSnapshot? enhanced = null)
    {
        return new MetricsPayload(
            timestampMs,
            string.Empty,
            displayName,
            false,
            0,
            0,
            0,
            0,
            0,
            "offline",
            dataSource,
            Array.Empty<ActivePort>(),
            enhanced ?? EnhancedModeSnapshot.Unavailable("collector mode", dataSource));
    }
}

internal sealed record ActivePort(
    int Port,
    int TcpConnections,
    int UdpEndpoints,
    int ConnectionCount,
    double RxBps,
    double TxBps,
    double RxPps,
    double TxPps,
    double RxAvgPacketBytes,
    double TxAvgPacketBytes,
    IReadOnlyList<PortConnection> Connections);

internal sealed record PortConnection(
    string Protocol,
    int Pid,
    string ProcessName,
    string LocalAddress,
    int LocalPort,
    string RemoteAddress,
    int RemotePort,
    string State,
    double RxBps,
    double TxBps,
    double RxPps,
    double TxPps,
    double RxAvgPacketBytes,
    double TxAvgPacketBytes);


internal sealed record AdapterInfo(
    string AdapterId,
    string Name,
    string Description,
    string Type,
    string Status,
    long LinkSpeedMbps,
    bool HasDefaultGateway,
    bool IsPreferred,
    bool IsPrimary);

internal sealed record EnhancedCollectorStatus(
    string Status,
    bool Available,
    bool Live,
    int Port,
    string WebSocketUrl,
    string HttpUrl,
    string? Error)
{
    public static EnhancedCollectorStatus Off(int port) => Create("off", false, port, null);

    public static EnhancedCollectorStatus Starting(int port) => Create("starting", false, port, null);

    public static EnhancedCollectorStatus Running(int port) => Create("live", true, port, null);

    public static EnhancedCollectorStatus Failed(int port, string error) => Create("failed", false, port, error);

    public static EnhancedCollectorStatus Unavailable(string reason) =>
        new("unavailable", false, false, 0, string.Empty, string.Empty, reason);

    private static EnhancedCollectorStatus Create(string status, bool live, int port, string? error) =>
        new(
            status,
            true,
            live,
            port,
            $"ws://127.0.0.1:{port}/metrics",
            $"http://127.0.0.1:{port}",
            error);
}

internal sealed record EnhancedModeSnapshot(
    bool Requested,
    string Status,
    string DataSource,
    string? Error)
{
    public static EnhancedModeSnapshot Unavailable(string reason, string dataSource) =>
        new(false, "unavailable", dataSource, reason);
}

internal static class JsonDefaults
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        WriteIndented = false,
    };
}
