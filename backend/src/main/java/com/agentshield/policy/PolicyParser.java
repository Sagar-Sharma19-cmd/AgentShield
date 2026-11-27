package com.agentshield.policy;

import com.agentshield.model.ActionType;
import com.agentshield.model.DecisionType;
import com.agentshield.model.ResourceSensitivity;
import org.yaml.snakeyaml.DumperOptions;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;
import org.yaml.snakeyaml.error.MarkedYAMLException;
import org.yaml.snakeyaml.error.YAMLException;
import org.yaml.snakeyaml.nodes.MappingNode;
import org.yaml.snakeyaml.nodes.Node;
import org.yaml.snakeyaml.nodes.NodeTuple;
import org.yaml.snakeyaml.nodes.ScalarNode;
import org.yaml.snakeyaml.nodes.SequenceNode;
import org.yaml.snakeyaml.nodes.Tag;
import org.yaml.snakeyaml.representer.Representer;

import java.io.StringReader;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Parses and validates a policy YAML document into a {@link CompiledPolicy}. Format: docs/policies.md.
 *
 * Safety: SnakeYAML is configured with {@link SafeConstructor} and the document is only COMPOSED into a node tree;
 * no Java object is ever constructed from it. Global tags are refused by the tag inspector, and any tag other than
 * the plain YAML core tags (map, seq, str, int, bool, null, float) is a validation error. Aliases to collections
 * are limited (alias bombs), recursive keys are refused, the document is limited to
 * {@value #MAX_CODE_POINTS} code points and {@value #MAX_NESTING_DEPTH} levels, and a policy has at most
 * {@value #MAX_RULES} rules. Patterns are plain substrings/prefixes/suffixes or a linear-time glob, never regex.
 *
 * All problems are collected and reported together, each with its 1-based line number.
 */
public final class PolicyParser {

    public static final int MAX_CODE_POINTS = 64 * 1024;
    public static final int MAX_RULES = 200;
    static final int MAX_ALIASES_FOR_COLLECTIONS = 10;
    static final int MAX_NESTING_DEPTH = 10;
    static final int MAX_PATTERNS_PER_LIST = 50;
    static final int MAX_PATTERN_LENGTH = 256;
    static final int MAX_TEXT_LENGTH = 500;
    static final int MAX_ID_LENGTH = 64;
    static final int MAX_TOOL_LENGTH = 255;
    /**
     * Total characters across every resource pattern in the policy. Bounds the work of one evaluation (each pattern
     * is at worst O(pattern x resource)), so a policy cannot make every gateway request slow.
     */
    public static final int MAX_TOTAL_PATTERN_CHARS = 8192;

    private static final Pattern KEBAB_CASE = Pattern.compile("[a-z0-9]+(-[a-z0-9]+)*");
    private static final Set<Tag> ALLOWED_TAGS =
            Set.of(Tag.MAP, Tag.SEQ, Tag.STR, Tag.INT, Tag.BOOL, Tag.NULL, Tag.FLOAT);

    private static final List<String> TOP_LEVEL_KEYS = List.of("description", "rules", "default");
    private static final List<String> RULE_KEYS =
            List.of("id", "description", "match", "decision", "riskScore", "resourceSensitivity", "reason");
    private static final List<String> MATCH_KEYS = List.of("actions", "tools", "resource");
    private static final List<String> RESOURCE_KEYS = List.of("contains", "startsWith", "endsWith", "glob");
    private static final List<String> DEFAULT_KEYS =
            List.of("description", "decision", "riskScore", "resourceSensitivity", "reason");

    private final List<PolicyValidationError> errors = new ArrayList<>();
    private int patternChars;

    private PolicyParser() {
    }

    /**
     * Parses and validates {@code yaml}, labelling the result with {@code version}.
     *
     * @throws PolicyValidationException with every problem found, each with a line number where one applies
     */
    public static CompiledPolicy parse(String yaml, int version) {
        return new PolicyParser().compile(yaml, version);
    }

    /** SHA-256 (lower-case hex) of the UTF-8 policy text, as stored in policy_versions.sha256. */
    public static String sha256(String yaml) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return java.util.HexFormat.of().formatHex(digest.digest(yaml.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }

    private CompiledPolicy compile(String yaml, int version) {
        if (yaml == null || yaml.isBlank()) {
            throw invalid(1, "The policy is empty. It needs a 'rules' list and a 'default'.");
        }
        if (yaml.codePointCount(0, yaml.length()) > MAX_CODE_POINTS) {
            throw invalid(null, "The policy is larger than " + MAX_CODE_POINTS + " characters.");
        }

        Node root;
        try {
            root = newYaml().compose(new StringReader(yaml));
        } catch (MarkedYAMLException e) {
            Integer line = e.getProblemMark() != null ? e.getProblemMark().getLine() + 1
                    : e.getContextMark() != null ? e.getContextMark().getLine() + 1 : null;
            String problem = e.getProblem() != null ? e.getProblem() : e.getMessage();
            throw invalid(line, "YAML syntax error: " + oneLine(problem) + ".");
        } catch (YAMLException e) {
            throw invalid(null, "The policy could not be read: " + oneLine(e.getMessage()) + ".");
        }
        if (root == null) {
            throw invalid(1, "The policy is empty. It needs a 'rules' list and a 'default'.");
        }
        checkTags(root, 0);
        if (!errors.isEmpty()) {
            throw new PolicyValidationException(errors);
        }

        Map<String, NodeTuple> top = mapping(root, "The policy", TOP_LEVEL_KEYS);
        if (top == null) {
            throw new PolicyValidationException(errors);
        }
        if (top.containsKey("description")) {
            text(top.get("description").getValueNode(), "description", MAX_TEXT_LENGTH);
        }

        List<PolicyRule> rules = new ArrayList<>();
        NodeTuple rulesTuple = top.get("rules");
        if (rulesTuple == null) {
            error(root, "Missing required key 'rules' (a list of rules; it may be empty).");
        } else {
            rules = rules(rulesTuple.getValueNode());
            if (patternChars > MAX_TOTAL_PATTERN_CHARS) {
                error(rulesTuple.getValueNode(), "The rules' resource patterns add up to " + patternChars
                        + " characters; the limit is " + MAX_TOTAL_PATTERN_CHARS + ".");
            }
        }

        PolicyRule defaultRule = null;
        NodeTuple defaultTuple = top.get("default");
        if (defaultTuple == null) {
            error(root, "Missing required key 'default' (decision, riskScore, resourceSensitivity, reason).");
        } else {
            defaultRule = defaultRule(defaultTuple.getValueNode());
        }

        if (!errors.isEmpty()) {
            throw new PolicyValidationException(errors);
        }
        return new CompiledPolicy(version, sha256(yaml), rules, defaultRule);
    }

    private static Yaml newYaml() {
        LoaderOptions options = new LoaderOptions();
        options.setAllowDuplicateKeys(false);
        options.setAllowRecursiveKeys(false);
        options.setMaxAliasesForCollections(MAX_ALIASES_FOR_COLLECTIONS);
        options.setNestingDepthLimit(MAX_NESTING_DEPTH);
        options.setCodePointLimit(MAX_CODE_POINTS);
        options.setTagInspector(tag -> false);
        options.setProcessComments(false);
        DumperOptions dumperOptions = new DumperOptions();
        return new Yaml(new SafeConstructor(options), new Representer(dumperOptions), dumperOptions, options);
    }

    /** Any tag other than the plain core tags (an explicit !tag, !!binary, !!set, !!timestamp, ...) is refused. */
    private void checkTags(Node node, int depth) {
        if (depth > MAX_NESTING_DEPTH) {
            error(node, "The policy is nested more than " + MAX_NESTING_DEPTH + " levels deep.");
            return;
        }
        if (!ALLOWED_TAGS.contains(node.getTag())) {
            error(node, "Tag '" + node.getTag().getValue() + "' is not allowed. Policies use plain YAML values only.");
            return;
        }
        if (node instanceof MappingNode map) {
            for (NodeTuple tuple : map.getValue()) {
                checkTags(tuple.getKeyNode(), depth + 1);
                checkTags(tuple.getValueNode(), depth + 1);
            }
        } else if (node instanceof SequenceNode seq) {
            for (Node item : seq.getValue()) {
                checkTags(item, depth + 1);
            }
        }
    }

    // ------------------------------------------------------------------ rules

    private List<PolicyRule> rules(Node node) {
        List<PolicyRule> rules = new ArrayList<>();
        if (!(node instanceof SequenceNode seq)) {
            if (!isNull(node)) {
                error(node, "'rules' must be a list of rules.");
            }
            return rules;
        }
        if (seq.getValue().size() > MAX_RULES) {
            error(node, "A policy can have at most " + MAX_RULES + " rules; this one has " + seq.getValue().size() + ".");
            return rules;
        }
        Map<String, Integer> idLines = new HashMap<>();
        for (Node item : seq.getValue()) {
            PolicyRule rule = rule(item, idLines);
            if (rule != null) {
                rules.add(rule);
            }
        }
        return rules;
    }

    private PolicyRule rule(Node node, Map<String, Integer> idLines) {
        Map<String, NodeTuple> keys = mapping(node, "A rule", RULE_KEYS);
        if (keys == null) {
            return null;
        }
        int errorsBefore = errors.size();
        requireKeys(node, keys, "A rule", RULE_KEYS);

        String id = keys.containsKey("id") ? ruleId(keys.get("id").getValueNode(), idLines) : null;
        String description = keys.containsKey("description")
                ? text(keys.get("description").getValueNode(), "description", MAX_TEXT_LENGTH) : null;
        Match match = keys.containsKey("match") ? match(keys.get("match").getValueNode()) : null;
        DecisionType decision = keys.containsKey("decision")
                ? enumValue(keys.get("decision").getValueNode(), "decision", DecisionType.class) : null;
        Integer riskScore = keys.containsKey("riskScore") ? score(keys.get("riskScore").getValueNode()) : null;
        ResourceSensitivity sensitivity = keys.containsKey("resourceSensitivity")
                ? enumValue(keys.get("resourceSensitivity").getValueNode(), "resourceSensitivity",
                ResourceSensitivity.class) : null;
        String reason = keys.containsKey("reason")
                ? text(keys.get("reason").getValueNode(), "reason", MAX_TEXT_LENGTH) : null;

        if (errors.size() > errorsBefore || match == null || riskScore == null) {
            return null;
        }
        return new PolicyRule(id, description, match.actions(), match.tools(), match.resource(), decision, riskScore,
                sensitivity, reason);
    }

    private String ruleId(Node node, Map<String, Integer> idLines) {
        String id = text(node, "id", MAX_ID_LENGTH);
        if (id == null) {
            return null;
        }
        if (!KEBAB_CASE.matcher(id).matches()) {
            error(node, "Rule id '" + id + "' must be kebab-case (lower-case letters and digits separated by "
                    + "single hyphens, for example 'deny-prod-delete').");
            return null;
        }
        if (CompiledPolicy.DEFAULT_RULE_ID.equals(id)) {
            error(node, "Rule id 'default' is reserved for the default decision.");
            return null;
        }
        Integer firstLine = idLines.putIfAbsent(id, line(node));
        if (firstLine != null) {
            error(node, "Duplicate rule id '" + id + "' (first used on line " + firstLine + ").");
            return null;
        }
        return id;
    }

    private record Match(Set<ActionType> actions, Set<String> tools, ResourceMatcher resource) {
    }

    private Match match(Node node) {
        Map<String, NodeTuple> keys = mapping(node, "'match'", MATCH_KEYS);
        if (keys == null) {
            return new Match(null, null, null);
        }
        Set<ActionType> actions = null;
        if (keys.containsKey("actions")) {
            List<ActionType> list = list(keys.get("actions").getValueNode(), "actions",
                    item -> enumValue(item, "action", ActionType.class));
            actions = list == null ? null : EnumSet.copyOf(list);
        }
        Set<String> tools = null;
        if (keys.containsKey("tools")) {
            List<String> list = list(keys.get("tools").getValueNode(), "tools",
                    item -> text(item, "tool", MAX_TOOL_LENGTH));
            tools = list == null ? null : new LinkedHashSet<>(list);
        }
        ResourceMatcher resource = keys.containsKey("resource") ? resource(keys.get("resource").getValueNode()) : null;
        return new Match(actions, tools, resource);
    }

    private ResourceMatcher resource(Node node) {
        Map<String, NodeTuple> keys = mapping(node, "'match.resource'", RESOURCE_KEYS);
        if (keys == null) {
            return null;
        }
        if (((MappingNode) node).getValue().isEmpty()) {
            error(node, "'match.resource' needs at least one of: " + String.join(", ", RESOURCE_KEYS)
                    + ". Leave 'resource' out to match any resource.");
            return null;
        }
        List<String> contains = patterns(keys, "contains");
        List<String> startsWith = patterns(keys, "startsWith");
        List<String> endsWith = patterns(keys, "endsWith");
        List<GlobPattern> globs = patterns(keys, "glob").stream().map(GlobPattern::new).toList();
        return new ResourceMatcher(contains, startsWith, endsWith, globs);
    }

    /** Lower-cased (Locale.ROOT), like the resource they are compared with. */
    private List<String> patterns(Map<String, NodeTuple> keys, String key) {
        if (!keys.containsKey(key)) {
            return List.of();
        }
        List<String> list = list(keys.get(key).getValueNode(), key, item -> text(item, "pattern", MAX_PATTERN_LENGTH));
        if (list == null) {
            return List.of();
        }
        list.forEach(p -> patternChars += p.length());
        return list.stream().map(p -> p.toLowerCase(Locale.ROOT)).toList();
    }

    private PolicyRule defaultRule(Node node) {
        Map<String, NodeTuple> keys = mapping(node, "'default'", DEFAULT_KEYS);
        if (keys == null) {
            return null;
        }
        List<String> required = List.of("decision", "riskScore", "resourceSensitivity", "reason");
        requireKeys(node, keys, "'default'", required);
        String description = keys.containsKey("description")
                ? text(keys.get("description").getValueNode(), "description", MAX_TEXT_LENGTH) : null;
        DecisionType decision = keys.containsKey("decision")
                ? enumValue(keys.get("decision").getValueNode(), "decision", DecisionType.class) : null;
        Integer riskScore = keys.containsKey("riskScore") ? score(keys.get("riskScore").getValueNode()) : null;
        ResourceSensitivity sensitivity = keys.containsKey("resourceSensitivity")
                ? enumValue(keys.get("resourceSensitivity").getValueNode(), "resourceSensitivity",
                ResourceSensitivity.class) : null;
        String reason = keys.containsKey("reason")
                ? text(keys.get("reason").getValueNode(), "reason", MAX_TEXT_LENGTH) : null;
        if (decision == null || riskScore == null || sensitivity == null || reason == null) {
            return null;
        }
        return new PolicyRule(CompiledPolicy.DEFAULT_RULE_ID, description, null, null, null, decision, riskScore,
                sensitivity, reason);
    }

    // ------------------------------------------------------------------ value helpers

    /** The mapping's entries by key, refusing unknown and duplicate keys. Null (with an error) if not a mapping. */
    private Map<String, NodeTuple> mapping(Node node, String what, List<String> allowed) {
        if (!(node instanceof MappingNode map)) {
            error(node, what + " must be a mapping of keys to values.");
            return null;
        }
        Map<String, NodeTuple> keys = new LinkedHashMap<>();
        for (NodeTuple tuple : map.getValue()) {
            Node keyNode = tuple.getKeyNode();
            if (!(keyNode instanceof ScalarNode scalar) || keyNode.getTag() != Tag.STR) {
                error(keyNode, what + " has a key that is not plain text.");
                continue;
            }
            String key = scalar.getValue();
            if (!allowed.contains(key)) {
                error(keyNode, "Unknown key '" + key + "' in " + lower(what) + ". Allowed keys: "
                        + String.join(", ", allowed) + ".");
                continue;
            }
            NodeTuple previous = keys.putIfAbsent(key, tuple);
            if (previous != null) {
                error(keyNode, "Duplicate key '" + key + "' in " + lower(what) + " (first on line "
                        + line(previous.getKeyNode()) + ").");
            }
        }
        return keys;
    }

    private void requireKeys(Node node, Map<String, NodeTuple> keys, String what, List<String> required) {
        List<String> missing = required.stream().filter(k -> !keys.containsKey(k)).toList();
        if (!missing.isEmpty()) {
            error(node, what + " is missing required key(s): " + String.join(", ", missing) + ".");
        }
    }

    private String text(Node node, String field, int maxLength) {
        if (!(node instanceof ScalarNode scalar) || node.getTag() != Tag.STR) {
            error(node, "'" + field + "' must be text" + (node instanceof ScalarNode ? " (put it in quotes)" : "") + ".");
            return null;
        }
        String value = scalar.getValue().strip();
        if (value.isEmpty()) {
            error(node, "'" + field + "' must not be empty.");
            return null;
        }
        if (value.length() > maxLength) {
            error(node, "'" + field + "' is longer than " + maxLength + " characters.");
            return null;
        }
        return value;
    }

    private Integer score(Node node) {
        if (!(node instanceof ScalarNode scalar) || node.getTag() != Tag.INT) {
            error(node, "'riskScore' must be a whole number from 0 to 100.");
            return null;
        }
        try {
            int value = Integer.parseInt(scalar.getValue().replace("_", ""));
            if (value < 0 || value > 100) {
                error(node, "'riskScore' must be from 0 to 100, not " + value + ".");
                return null;
            }
            return value;
        } catch (NumberFormatException e) {
            error(node, "'riskScore' must be a whole number from 0 to 100.");
            return null;
        }
    }

    private <E extends Enum<E>> E enumValue(Node node, String field, Class<E> type) {
        String allowed = Arrays.stream(type.getEnumConstants()).map(Enum::name).collect(Collectors.joining(", "));
        if (!(node instanceof ScalarNode scalar) || node.getTag() != Tag.STR) {
            error(node, "'" + field + "' must be one of: " + allowed + ".");
            return null;
        }
        try {
            return Enum.valueOf(type, scalar.getValue());
        } catch (IllegalArgumentException e) {
            error(node, "Invalid " + field + " '" + abbreviate(scalar.getValue()) + "'. Allowed: " + allowed + ".");
            return null;
        }
    }

    /** A non-empty list of at most MAX_PATTERNS_PER_LIST items. Null (with errors) when invalid. */
    private <T> List<T> list(Node node, String field, Function<Node, T> item) {
        if (!(node instanceof SequenceNode seq)) {
            error(node, "'" + field + "' must be a list, for example " + field + ": [\"...\"].");
            return null;
        }
        if (seq.getValue().isEmpty()) {
            error(node, "'" + field + "' must not be empty. Leave it out to match anything.");
            return null;
        }
        if (seq.getValue().size() > MAX_PATTERNS_PER_LIST) {
            error(node, "'" + field + "' has more than " + MAX_PATTERNS_PER_LIST + " entries.");
            return null;
        }
        int errorsBefore = errors.size();
        List<T> values = new ArrayList<>();
        for (Node child : seq.getValue()) {
            T value = item.apply(child);
            if (value != null) {
                values.add(value);
            }
        }
        return errors.size() > errorsBefore ? null : values;
    }

    private static boolean isNull(Node node) {
        return node.getTag() == Tag.NULL;
    }

    private void error(Node node, String message) {
        errors.add(new PolicyValidationError(line(node), message));
    }

    private PolicyValidationException invalid(Integer line, String message) {
        errors.add(new PolicyValidationError(line, message));
        return new PolicyValidationException(errors);
    }

    private static int line(Node node) {
        return node.getStartMark() == null ? 1 : node.getStartMark().getLine() + 1;
    }

    private static String lower(String what) {
        return what.startsWith("'") ? what : Character.toLowerCase(what.charAt(0)) + what.substring(1);
    }

    private static String oneLine(String text) {
        return text == null ? "unknown problem" : text.replaceAll("\\s+", " ").strip();
    }

    private static String abbreviate(String value) {
        return value.length() <= 40 ? value : value.substring(0, 40) + "…";
    }
}
