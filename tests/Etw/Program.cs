using System.Net;

static void Require(bool ok, string name)
{
    if (!ok) throw new Exception(name);
}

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
