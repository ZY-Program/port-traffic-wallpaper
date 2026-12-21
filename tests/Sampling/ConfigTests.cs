using System.Text.Json;
using static Assert;

internal static class ConfigTests
{
    public static void Run()
    {
        var workspace = Directory.CreateTempSubdirectory("netstat-config-");
        try
        {
            var cwd = workspace.CreateSubdirectory("caller").FullName;
            var app = workspace.CreateSubdirectory("app").FullName;
            using var errors = new StringWriter();
            Check(HelperConfig.Load(cwd, app, errors) == new HelperConfig(), "default config");
            var file = Path.Combine(app, "helper-config.json");
            File.WriteAllText(file, """{"AdapterId":"  Wi-Fi  ","sampleIntervalMs":9,"port":18100}""");
            var config = HelperConfig.Load(cwd, app, errors);
            Check(config == new HelperConfig { AdapterId = "Wi-Fi", Port = 18100 }, "old config");
            File.WriteAllText(Path.Combine(cwd, "helper-config.json"), """{"port":18099}""");
            Check(HelperConfig.Load(cwd, app, errors).Port == 18099, "caller before app");
            var primary = Path.Combine(Directory.CreateDirectory(Path.Combine(cwd, "config")).FullName, "helper-config.json");
            File.WriteAllText(primary, """{"adapterId":"  ","sampleIntervalMs":6000,"port":99,"enhancedPort":65536}""");
            Check(HelperConfig.Load(cwd, app, errors) == new HelperConfig { SampleIntervalMs = 5000 },
                "nested config, interval clamp and port validation");

            File.WriteAllText(primary, "{");
            Check(HelperConfig.Load(cwd, app, errors) == new HelperConfig() &&
                errors.ToString().Contains("Failed") && File.ReadAllText(primary) == "{",
                "report invalid config and leave it untouched");
            var cli = config.WithOverrides(["--PORT", "1024", "--enhanced-port", "65535"]);
            Check(cli.Port == 1024 && cli.EnhancedPort == 65535, "override bounds");
            Check(HelperRunMode.FromArgs(["--collector"], cli).Port == 65535, "collector default");
            Check(HelperRunMode.FromArgs(["--collector", "--port", "18001"], cli).Port == 18001, "collector override");
        }
        finally
        {
            workspace.Delete(recursive: true);
        }

        var frame = MetricsPayload.Offline(42, "No active adapter", "standard", new(false, "off", "standard", null));
        var json = JsonSerializer.Serialize(frame, JsonDefaults.Options);
        using var doc = JsonDocument.Parse(json);
        var row = doc.RootElement;
        Check(row.GetProperty("timestampMs").GetInt64() == 42 && row.GetProperty("rxBps").GetDouble() == 0 &&
            row.GetProperty("activePorts").GetArrayLength() == 0 &&
            !row.GetProperty("enhanced").TryGetProperty("error", out _), "JSON naming and null omission");
    }
}
