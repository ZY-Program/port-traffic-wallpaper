using System.Diagnostics;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text.Json;

// Keep the secondary loopback endpoint for old viewers. The parent consumes only its private pipe.
internal sealed class CollectorProcess(HelperConfig config)
{
    public async Task RunAsync(Action<MetricsPayload> accept, CancellationToken token)
    {
        var id = Guid.NewGuid().ToString("N");
        using var pipe = CreatePipe(id);
        token.ThrowIfCancellationRequested();
        using var child = Process.Start(Launch(id))
            ?? throw new InvalidOperationException("Cannot start the collector.");
        using var lifetime = CancellationTokenSource.CreateLinkedTokenSource(token);
        var exited = child.WaitForExitAsync(lifetime.Token);
        try
        {
            var connected = pipe.WaitForConnectionAsync(lifetime.Token);
            await WaitForOwnerAsync(connected, exited, TimeSpan.FromSeconds(12), token);
            await ReadFramesAsync(pipe, accept, Math.Max(1800, config.SampleIntervalMs * 2 + 500), token);
        }
        finally { lifetime.Cancel(); }
    }

    internal static NamedPipeServerStream CreatePipe(string id)
    {
        var name = "Netstat-" + id;
        if (!OperatingSystem.IsWindows())
            return new NamedPipeServerStream(name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte,
                PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);

        // CurrentUserOnly compares elevation as well. Allow the same SID on either side of UAC.
        using var identity = WindowsIdentity.GetCurrent();
        var security = new PipeSecurity();
        security.SetAccessRuleProtection(true, false);
        security.AddAccessRule(new PipeAccessRule(identity.User!, PipeAccessRights.FullControl,
            System.Security.AccessControl.AccessControlType.Allow));
        return NamedPipeServerStreamAcl.Create(name, PipeDirection.InOut, 1,
            PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 65536, 65536, security);
    }

    internal static async Task WaitForOwnerAsync(Task connected, Task exited, TimeSpan timeout, CancellationToken token)
    {
        var completed = await Task.WhenAny(connected, exited).WaitAsync(timeout, token);
        token.ThrowIfCancellationRequested();
        if (completed == exited) throw new IOException("Collector exited before connecting.");
        await connected;
    }

    private ProcessStartInfo Launch(string id)
    {
        if (!OperatingSystem.IsWindows()) throw new PlatformNotSupportedException("ETW requires Windows.");
        // Use the same host even when elevation does not inherit DOTNET_ROOT.
        var runtime = new DirectoryInfo(RuntimeEnvironment.GetRuntimeDirectory());
        var dotnet = Path.Combine(runtime.Parent?.Parent?.Parent?.FullName ?? runtime.FullName, "dotnet.exe");
        var frameworkDependent = !File.Exists(Path.Combine(AppContext.BaseDirectory, "coreclr.dll")) && File.Exists(dotnet);
        var start = new ProcessStartInfo
        {
            FileName = frameworkDependent ? dotnet : Environment.ProcessPath!,
            WorkingDirectory = Environment.CurrentDirectory,
            UseShellExecute = true,
            Verb = "runas",
            WindowStyle = ProcessWindowStyle.Hidden
        };
        if (frameworkDependent) start.ArgumentList.Add(typeof(CollectorProcess).Assembly.Location);
        foreach (var arg in new[] { "--collector", "--port", config.EnhancedPort.ToString(), "--owner-pipe", id })
            start.ArgumentList.Add(arg);
        return start;
    }

    internal static async Task ReadFramesAsync(Stream stream, Action<MetricsPayload> accept,
        int freshnessMs, CancellationToken token)
    {
        using var reader = new StreamReader(stream, leaveOpen: true);
        var first = true;
        while (true)
        {
            using var deadline = CancellationTokenSource.CreateLinkedTokenSource(token);
            deadline.CancelAfter(first ? 12000 : freshnessMs);
            var line = await reader.ReadLineAsync(deadline.Token) ?? throw new IOException("Collector stopped.");
            var frame = JsonSerializer.Deserialize<MetricsPayload>(line, JsonDefaults.Options);
            if (frame is not {DataSource: "etw", ActivePorts: not null})
                throw new InvalidDataException("Unexpected collector frame.");
            token.ThrowIfCancellationRequested();
            accept(frame);
            first = false;
        }
    }
}

internal sealed class OwnerLink : IDisposable
{
    private readonly NamedPipeClientStream pipe;
    private OwnerLink(NamedPipeClientStream pipe) => this.pipe = pipe;

    public static async Task<OwnerLink?> ConnectAsync(string[] args, bool collector, CancellationToken token)
    {
        int index = Array.IndexOf(args, "--owner-pipe");
        if (!collector || index < 0) return null;
        if (index + 1 == args.Length || !Guid.TryParseExact(args[index + 1], "N", out var id))
            throw new ArgumentException("Invalid owner pipe.");
        var pipe = new NamedPipeClientStream(".", "Netstat-" + id.ToString("N"), PipeDirection.InOut,
            PipeOptions.Asynchronous, TokenImpersonationLevel.Identification);
        try
        {
            await pipe.ConnectAsync(3000, token);
            return new OwnerLink(pipe);
        }
        catch { pipe.Dispose(); throw; }
    }

    // A closed parent handle (including termination) releases the collector even in a long sample interval.
    public async Task WatchAsync(IHostApplicationLifetime host)
    {
        try { await pipe.ReadAsync(new byte[1], host.ApplicationStopping); }
        catch (Exception ex) when (ex is IOException or OperationCanceledException or ObjectDisposedException) { }
        finally { host.StopApplication(); }
    }

    public async Task SendAsync(MetricsPayload frame, CancellationToken token)
    {
        await pipe.WriteAsync(JsonSerializer.SerializeToUtf8Bytes(frame, JsonDefaults.Options), token);
        await pipe.WriteAsync(new byte[] { 10 }, token);
    }

    public void Dispose() => pipe.Dispose();
}
