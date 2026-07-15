import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

function findElement(
  node: ReactNode,
  predicate: (element: ReactElement<Record<string, unknown>>) => boolean,
): ReactElement<Record<string, unknown>> | undefined {
  if (!isValidElement<Record<string, unknown>>(node)) return undefined;
  if (predicate(node)) return node;

  for (const child of Children.toArray(node.props.children as ReactNode)) {
    const found = findElement(child, predicate);
    if (found) return found;
  }
  return undefined;
}

afterEach(() => {
  vi.doUnmock("~/hooks/useTheme");
  vi.resetModules();
  vi.restoreAllMocks();
});

describe("SidebarSettingsMenu", () => {
  it("forwards quick mode, style, and full-settings actions", async () => {
    const setTheme = vi.fn();
    const setThemeStyle = vi.fn();
    const onOpenFullSettings = vi.fn();
    vi.doMock("~/hooks/useTheme", () => ({
      useTheme: () => ({
        resolvedTheme: "light",
        setTheme,
        themeStyle: "midnight-slate",
        setThemeStyle,
      }),
    }));

    const { SidebarSettingsMenu } = await import("./SidebarSettingsMenu");
    const tree = SidebarSettingsMenu({ onOpenFullSettings });
    const darkModeSwitch = findElement(
      tree,
      (element) =>
        element.props.variant === "switch" && typeof element.props.onCheckedChange === "function",
    );
    const styleGroup = findElement(
      tree,
      (element) =>
        element.props.value === "midnight-slate" &&
        typeof element.props.onValueChange === "function",
    );
    const fullSettingsItem = findElement(
      tree,
      (element) => element.props.onClick === onOpenFullSettings,
    );

    if (!darkModeSwitch || !styleGroup || !fullSettingsItem) {
      expect.unreachable("expected every quick appearance control");
    }

    expect(darkModeSwitch.props.checked).toBe(false);
    (darkModeSwitch.props.onCheckedChange as (checked: boolean) => void)(true);
    (darkModeSwitch.props.onCheckedChange as (checked: boolean) => void)(false);
    (styleGroup.props.onValueChange as (value: string) => void)("neon-terminal");
    (styleGroup.props.onValueChange as (value: string) => void)("not-a-theme");
    (fullSettingsItem.props.onClick as () => void)();

    expect(setTheme).toHaveBeenNthCalledWith(1, "dark");
    expect(setTheme).toHaveBeenNthCalledWith(2, "light");
    expect(setThemeStyle).toHaveBeenCalledOnce();
    expect(setThemeStyle).toHaveBeenCalledWith("neon-terminal");
    expect(onOpenFullSettings).toHaveBeenCalledOnce();
  });
});
