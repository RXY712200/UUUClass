using System.Text.Json.Nodes;

namespace UUUClass.Native.Core;

/// <summary>Small accessors over the authoritative state document.</summary>
public static class Json
{
    public static JsonNode? Get(this JsonNode? node, string? key) =>
        key != null && node is JsonObject obj && obj.TryGetPropertyValue(key, out var value) ? value : null;

    public static JsonNode? At(this JsonNode? node, int index)
    {
        if (node is not JsonArray array || array.Count == 0) return null;
        if (index < 0) index += array.Count;
        return index >= 0 && index < array.Count ? array[index] : null;
    }

    public static JsonArray Arr(this JsonNode? node) => node as JsonArray ?? new JsonArray();

    public static string Str(this JsonNode? node, string key, string fallback = "") =>
        node.Get(key) is JsonValue value && value.TryGetValue<string>(out var text) ? text : fallback;

    // Numbers arrive either as a parsed JSON element or, for values this client
    // builds itself, as a typed JsonValue (int/long/double). Accept every numeric
    // representation instead of silently reading zero.
    private static long AsLong(JsonNode? node, long fallback)
    {
        if (node is not JsonValue value) return fallback;
        if (value.TryGetValue<long>(out var asLong)) return asLong;
        if (value.TryGetValue<int>(out var asInt)) return asInt;
        if (value.TryGetValue<double>(out var asDouble) && !double.IsNaN(asDouble) && !double.IsInfinity(asDouble))
            return (long)asDouble;
        if (value.TryGetValue<string>(out var asText) && long.TryParse(asText, out var parsed)) return parsed;
        return fallback;
    }

    public static long Long(this JsonNode? node, string key, long fallback = 0) =>
        AsLong(node.Get(key), fallback);

    public static long Long(this JsonNode? node, long fallback = 0) => AsLong(node, fallback);

    public static bool Bool(this JsonNode? node, string key, bool fallback = false) =>
        node.Get(key) is JsonValue value && value.TryGetValue<bool>(out var flag) ? flag : fallback;

    // Classroom end and attendance close are timestamps in durable state.
    public static bool HasEnded(this JsonNode? node) => node.Bool("ended") || node.Long("ended") > 0;

    public static IEnumerable<(string Key, JsonNode? Value)> Entries(this JsonNode? node)
    {
        if (node is not JsonObject obj) yield break;
        foreach (var pair in obj) yield return (pair.Key, pair.Value);
    }

    public static int Count(this JsonNode? node) => node is JsonArray array ? array.Count : node is JsonObject obj ? obj.Count : 0;
}
