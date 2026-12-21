using System.Net;

static void Require(bool ok, string name)
{
    if (!ok) throw new Exception(name);
}

await ControlTests.Run();
EtwNormalizationSelfTest.Run();
var host = IPAddress.Parse("192.0.2.9");
var peer = IPAddress.Parse("203.0.113.8");
var addresses = new HashSet<IPAddress> { host };
var packet = new PacketKey("udp", -1, peer, 0, host, 65535);
var answer = new LocalFlow("udp", 0, host, 65535, peer, 0);
Require(LocalFlow.Resolve(packet, addresses) == answer, "port boundaries");
Require(LocalFlow.Resolve(packet with { Destination = host.MapToIPv6() }, addresses) == answer,
    "mapped event address");
Require(LocalFlow.Resolve(packet, new HashSet<IPAddress> { host.MapToIPv6() }) == answer,
    "mapped adapter");
Require(LocalFlow.Resolve(packet, new HashSet<IPAddress>())?.LocalPort == 0, "empty address fallback");
Require(LocalFlow.Resolve(packet, new HashSet<IPAddress> { host, peer })?.LocalPort == 0, "both local");
Require(LocalFlow.Resolve(packet with { SourcePort = -1 }, addresses) is null, "invalid remote port");
Require(LocalFlow.Resolve(packet with { DestinationPort = 65536 }, addresses) is null, "invalid local port");
Require(LocalFlow.Resolve(packet with { Source = IPAddress.Loopback.MapToIPv6() },
    new HashSet<IPAddress>()) is null, "mapped loopback");
Console.WriteLine("Dual-stack endpoint counterexamples passed.");

var table = new ActivePort(65535, 3, 0, 3, 0, 0, 0, 0, 0, 0, []);
var online = MetricsPayload.Offline(123, "test") with {
    Status = "online", AdapterId = "adapter", RxBps = 4400, ActivePorts = [table]
};
var window = new FlowWindow(pid => $"process-{pid}");
var up = new PacketKey("tcp", 1, host, 65535, peer, 443);
var down = new PacketKey("tcp", 1, peer, 443, host, 65535);
window.Record(up, PacketDirection.Tx, 100, 10);
window.Record(up, PacketDirection.Rx, 600, 20);
window.Record(down, PacketDirection.Rx, 200, 30);
window.Record(packet, PacketDirection.Rx, 100, 40);
window.Record(up with { SourcePort = 80 }, PacketDirection.Tx, 50, 40);
window.Record(up with { Source = IPAddress.Parse("192.0.2.11"), SourcePort = 81 },
    PacketDirection.Rx, 900, 45);
var snapshot = window.Collect(online, addresses, 0.5, 50);
Require(snapshot.DataSource == "etw" && snapshot.RxBps == 4400, "adapter counters preserved");
Require(snapshot.ActivePorts.Select(p => p.Port).SequenceEqual(new[] { 80, 65535 }),
    "event-only port included, other adapter excluded, ascending order");
var row = snapshot.ActivePorts[1];
Require(row is { ConnectionCount: 3, TcpConnections: 3, RxBps: 1800, TxBps: 200,
    RxPps: 6, TxPps: 2, RxAvgPacketBytes: 300, TxAvgPacketBytes: 100 },
    "table counts preserved, weighted packet mean");
Require(row.Connections.Count == 2 &&
    row.Connections[0] is { Protocol: "tcp", Pid: 1, ProcessName: "process-1",
        RemotePort: 443, LocalPort: 65535, RxBps: 1600, TxBps: 200, RxPps: 4, TxPps: 2,
        RxAvgPacketBytes: 400 } && row.Connections[1].Protocol == "udp", "bidirectional merge and sort");
Require(window.Collect(online, addresses, 1, 1000).ActivePorts[1].Connections
    .All(c => c is { State: "idle", RxBps: 0, TxBps: 0, RxPps: 0, TxPps: 0 }), "idle without duplicate counts");
Require(window.Collect(online, addresses, 1, 5100).ActivePorts.Single() == table, "expire only ETW detail");
window.Record(up, PacketDirection.Rx, 500, 5101);
Require(window.Collect(online, addresses, 5, 10100).ActivePorts.Single().RxBps == 100,
    "the 5 s sample window must not drop packets older than 4 s");
window.Record(up, PacketDirection.Rx, 99, 10101);
Require(window.Collect(MetricsPayload.Offline(9, "offline"), addresses, 1, 10110).ActivePorts.Count == 0,
    "offline clears prior flows and drains pending window");
Require(window.Collect(online, addresses, 1, 10120).ActivePorts.Single() == table, "offline counts never replay");
Console.WriteLine("Window accounting, idle retention and offline recovery passed.");

static void Throws<T>(Action action) where T : Exception
{
    try { action(); }
    catch (T) { return; }
    throw new Exception($"expected {typeof(T).Name}");
}

using var cancel = new CancellationTokenSource();
var fake = new FakePump();
using (var meter = new EtwMeter(_ => fake))
{
    meter.Start(cancel.Token);
    Throws<InvalidOperationException>(() => meter.Start(cancel.Token));
    cancel.Cancel();
    meter.Dispose();
    Require(fake.Stops == 1, "cancel and multiple disposals stop only the owned pump once");
    Throws<ObjectDisposedException>(() => meter.Enrich(online, 1));
}

using (var meter = new EtwMeter(_ => throw new Exception("unexpected start")))
    Throws<OperationCanceledException>(() => meter.Start(cancel.Token));

using (var meter = new EtwMeter(_ => throw new UnauthorizedAccessException()))
    Throws<UnauthorizedAccessException>(() => meter.Start(default));

var failed = new FakePump { Fail = true };
using (var meter = new EtwMeter(_ => failed))
{
    meter.Start(default);
    var offline = MetricsPayload.Offline(0, "test");
    Require(SpinWait.SpinUntil(() =>
    {
        try { meter.Enrich(offline, 1); }
        catch (InvalidOperationException ex) when (ex.InnerException is IOException) { return true; }
        return false;
    }, TimeSpan.FromSeconds(3)), "unexpected processing failures must reach the host");
    Require(failed.Stops == 1, "interrupted worker released");
}
Console.WriteLine("Session ownership, start failure, cancellation and interruption passed.");

sealed class FakePump : IEventPump
{
    public bool Fail { get; init; }
    public int Stops { get; private set; }
    private readonly TaskCompletionSource stopped = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public void Process()
    {
        if (Fail) throw new IOException("fake stream closed");
        stopped.Task.Wait(TimeSpan.FromSeconds(5));
    }

    public void Dispose()
    {
        Stops++;
        stopped.TrySetResult();
    }
}
