using System.Text.Json;

internal sealed record HelperConfig
{
    public string? AdapterId { get; init; }
    public int SampleIntervalMs { get; init; } = 100;
    public int Port { get; init; } = 17391;
    public int EnhancedPort { get; init; } = 17392;

    public static HelperConfig Load() =>
        Load(Environment.CurrentDirectory, AppContext.BaseDirectory, Console.Error);

    internal static HelperConfig Load(string current, string app, TextWriter errors)
    {
        foreach (var root in new[] { current, app }.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            foreach (var name in new[] { "config/helper-config.json", "helper-config.json" })
            {
                var path = Path.Combine(root, name);
                if (!File.Exists(path)) continue;
                try
                {
                    using var stream = File.OpenRead(path);
                    return (JsonSerializer.Deserialize<HelperConfig>(stream, JsonDefaults.Options) ?? new()).Normalize();
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException)
                {
                    errors.WriteLine($"Failed to read config '{path}': {e.Message}");
                    return new();
                }
            }
        }
        return new();
    }

    public HelperConfig WithOverrides(string[] args) =>
        (this with
        {
            Port = ReadPort(args, "--port", Port),
            EnhancedPort = ReadPort(args, "--enhanced-port", EnhancedPort)
        }).Normalize();

    internal static int ReadPort(string[] args, string key, int fallback)
    {
        for (var i = 0; i + 1 < args.Length; i++)
            if (args[i].Equals(key, StringComparison.OrdinalIgnoreCase) &&
                int.TryParse(args[i + 1], out var value))
                fallback = value;
        return fallback;
    }

    private HelperConfig Normalize() => this with
    {
        AdapterId = string.IsNullOrWhiteSpace(AdapterId) ? null : AdapterId.Trim(),
        Port = Port is >= 1024 and <= 65535 ? Port : 17391,
        EnhancedPort = EnhancedPort is >= 1024 and <= 65535 ? EnhancedPort : 17392,
        SampleIntervalMs = Math.Clamp(SampleIntervalMs, 100, 5000)
    };
}

internal sealed record HelperRunMode(bool IsCollector, int Port)
{
    public static HelperRunMode FromArgs(string[] args, HelperConfig config)
    {
        var collector = args.Contains("--collector", StringComparer.OrdinalIgnoreCase);
        var port = collector ? config.EnhancedPort : config.Port;
        var explicitPort = HelperConfig.ReadPort(args, "--port", port);
        return new(collector, explicitPort is >= 1024 and <= 65535 ? explicitPort : port);
    }
}
