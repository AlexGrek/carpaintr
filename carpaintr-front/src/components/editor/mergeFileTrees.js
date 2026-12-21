// Merges the default (common) and the user's file trees returned by the editor
// list endpoints. A user file shadows the default file at the same path, which
// matches how the backend resolves catalog files.

export const ORIGIN_DEFAULT = "default";
export const ORIGIN_USER = "user";
export const ORIGIN_OVERRIDDEN = "overridden";

const entryName = (node) => (node.File ?? node.Directory).name;
const entryKey = (node) => `${"File" in node ? "f" : "d"}:${entryName(node)}`;

function mergeChildren(defaults = [], user = []) {
  const userByKey = new Map(user.map((node) => [entryKey(node), node]));
  const merged = defaults.map((node) => {
    const key = entryKey(node);
    const own = userByKey.get(key);
    userByKey.delete(key);
    if ("File" in node) {
      return own
        ? { ...own, origin: ORIGIN_OVERRIDDEN }
        : { ...node, origin: ORIGIN_DEFAULT };
    }
    return {
      Directory: {
        name: node.Directory.name,
        children: mergeChildren(
          node.Directory.children,
          own?.Directory.children,
        ),
      },
    };
  });
  for (const node of userByKey.values()) {
    if ("File" in node) {
      merged.push({ ...node, origin: ORIGIN_USER });
    } else {
      merged.push({
        Directory: {
          name: node.Directory.name,
          children: mergeChildren([], node.Directory.children),
        },
      });
    }
  }
  return merged.sort((a, b) => {
    const left = entryName(a);
    const right = entryName(b);
    if (left === right) return 0;
    return left < right ? -1 : 1;
  });
}

export function mergeFileTrees(defaults, user) {
  return {
    Directory: {
      name: "",
      children: mergeChildren(
        defaults?.Directory?.children,
        user?.Directory?.children,
      ),
    },
  };
}
