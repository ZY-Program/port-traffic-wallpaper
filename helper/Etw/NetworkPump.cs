using Microsoft.Diagnostics.Tracing.Parsers;
using Microsoft.Diagnostics.Tracing.Session;

// One disposable handle per collector. Never attach to or restart a session.
internal sealed class NetworkPump : IEventPump
{
    private readonly TraceEventSession session;
    private readonly Action process;

    public NetworkPump(FlowWindow window)
    {
        if (!OperatingSystem.IsWindowsVersionAtLeast(6, 2))
            throw new PlatformNotSupportedException("Named kernel sessions require Windows 8 or newer.");

        var name = $"Netstat-Network-{Environment.ProcessId}-{Guid.NewGuid():N}";
        session = new TraceEventSession(name, TraceEventSessionOptions.Create |
            TraceEventSessionOptions.NoRestartOnCreate) { StopOnDispose = true, BufferSizeMB = 16 };
        try
        {
            session.EnableKernelProvider(KernelTraceEventParser.Keywords.NetworkTCPIP);
            var source = session.Source;
            var kernel = source.Kernel;
            process = () => source.Process();

            kernel.TcpIpSend += e => window.Record(
                new("tcp", e.ProcessID, e.saddr, e.sport, e.daddr, e.dport),
                PacketDirection.Tx, e.size, Environment.TickCount64);
            kernel.TcpIpRecv += e => window.Record(
                new("tcp", e.ProcessID, e.saddr, e.sport, e.daddr, e.dport),
                PacketDirection.Rx, e.size, Environment.TickCount64);
            kernel.TcpIpSendIPV6 += e => window.Record(
                new("tcp", e.ProcessID, e.saddr, e.sport, e.daddr, e.dport),
                PacketDirection.Tx, e.size, Environment.TickCount64);
            kernel.TcpIpRecvIPV6 += e => window.Record(
                new("tcp", e.ProcessID, e.saddr, e.sport, e.daddr, e.dport),
                PacketDirection.Rx, e.size, Environment.TickCount64);
            kernel.UdpIpSend += e => window.Record(
                new("udp", e.ProcessID, e.saddr, e.sport, e.daddr, e.dport),
                PacketDirection.Tx, e.size, Environment.TickCount64);
            kernel.UdpIpRecv += e => window.Record(
                new("udp", e.ProcessID, e.saddr, e.sport, e.daddr, e.dport),
                PacketDirection.Rx, e.size, Environment.TickCount64);
            kernel.UdpIpSendIPV6 += e => window.Record(
                new("udp", e.ProcessID, e.saddr, e.sport, e.daddr, e.dport),
                PacketDirection.Tx, e.size, Environment.TickCount64);
            kernel.UdpIpRecvIPV6 += e => window.Record(
                new("udp", e.ProcessID, e.saddr, e.sport, e.daddr, e.dport),
                PacketDirection.Rx, e.size, Environment.TickCount64);
        }
        catch
        {
            session.Dispose();
            throw;
        }
    }

    public void Process() => process();

    public void Dispose()
    {
        try { session.Source.StopProcessing(); }
        finally { session.Dispose(); }
    }
}
