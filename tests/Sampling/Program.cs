AdapterTests.Run();
Console.WriteLine("Adapter checks passed.");

internal static class Assert
{
    public static void Check(bool condition, string test)
    {
        if (!condition) throw new InvalidOperationException(test);
    }
}
