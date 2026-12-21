using System.Net;
using System.Net.NetworkInformation;
using static Assert;

internal static class PortTests
{
    public static void Run()
    {
        var local = IPAddress.Parse("192.0.2.10");
        var other = IPAddress.Parse("192.0.2.11");
        var ports = PortActivityReader.Aggregate(new HashSet<IPAddress> { local },
            [
                (new(local, 443), TcpState.Established),
                (new(local, 443), TcpState.SynReceived),
                (new(local, 443), TcpState.SynSent),
                (new(local, 65535), TcpState.CloseWait),
                (new(local, 445), TcpState.TimeWait),
                (new(local, 446), TcpState.Listen),
                (new(other, 447), TcpState.Established),
                (new(IPAddress.Loopback, 448), TcpState.Established)
            ],
            [
                new(IPAddress.Any, 0),
                new(IPAddress.IPv6Any, 443),
                new(local, 443),
                new(other, 449),
                new(IPAddress.IPv6Loopback, 450)
            ]);
        Check(ports.Select(p => (p.Port, p.TcpConnections, p.UdpEndpoints, p.ConnectionCount))
            .SequenceEqual([(0, 0, 1, 1), (443, 3, 2, 5), (65535, 1, 0, 1)]), "local table counts");
        Check(ports.All(p => p.Connections.Count == 0 && p.RxBps == 0 && p.TxBps == 0),
            "standard mode does not attribute throughput to individual ports");

        var unknown = PortActivityReader.Aggregate(new HashSet<IPAddress>(), [],
            [new(other, 1), new(IPAddress.Loopback, 2)]);
        Check(unknown.Count == 1 && unknown[0].Port == 1, "unknown addresses fallback");
    }
}
