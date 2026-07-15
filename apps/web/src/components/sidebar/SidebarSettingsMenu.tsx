import { SettingsIcon, SlidersHorizontalIcon } from "lucide-react";
import type { ReactElement } from "react";

import { useTheme, type ThemeStyle } from "~/hooks/useTheme";

import { Button } from "../ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";

const THEME_STYLE_OPTIONS = [
  ["midnight-slate", "Midnight Slate"],
  ["clean-mono", "Clean Mono"],
  ["neon-terminal", "Neon Terminal"],
  ["glass-workspace", "Glass Workspace"],
] as const satisfies ReadonlyArray<readonly [ThemeStyle, string]>;

function isSidebarThemeStyle(value: string): value is ThemeStyle {
  return THEME_STYLE_OPTIONS.some(([themeStyle]) => themeStyle === value);
}

export interface SidebarSettingsMenuProps {
  /** Optional existing settings button. Menu behavior and accessibility props are merged onto it. */
  readonly trigger?: ReactElement;
  readonly onOpenFullSettings: () => void;
}

export function SidebarSettingsMenu({ trigger, onOpenFullSettings }: SidebarSettingsMenuProps) {
  const { themeStyle, setThemeStyle, resolvedTheme, setTheme } = useTheme();

  const settingsTrigger = trigger ?? (
    <Button
      aria-label="Appearance settings"
      size="icon-xs"
      variant="ghost"
      className="text-muted-foreground hover:text-foreground"
    >
      <SettingsIcon aria-hidden="true" />
    </Button>
  );

  return (
    <Menu>
      <MenuTrigger render={settingsTrigger} />
      <MenuPopup align="end" side="top" className="min-w-52">
        <MenuGroup>
          <MenuGroupLabel>Appearance</MenuGroupLabel>
          <MenuCheckboxItem
            checked={resolvedTheme === "dark"}
            onCheckedChange={(checked) => setTheme(checked ? "dark" : "light")}
            variant="switch"
          >
            Dark mode
          </MenuCheckboxItem>
        </MenuGroup>

        <MenuSeparator />
        <MenuRadioGroup
          value={themeStyle}
          onValueChange={(value) => {
            if (!isSidebarThemeStyle(value) || value === themeStyle) return;
            setThemeStyle(value);
          }}
        >
          <MenuGroupLabel>Workspace style</MenuGroupLabel>
          {THEME_STYLE_OPTIONS.map(([value, label]) => (
            <MenuRadioItem key={value} value={value}>
              {label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>

        <MenuSeparator />
        <MenuItem onClick={onOpenFullSettings}>
          <SlidersHorizontalIcon aria-hidden="true" />
          Open full settings
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
