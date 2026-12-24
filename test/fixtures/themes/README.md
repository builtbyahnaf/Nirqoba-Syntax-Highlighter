# Theme scope fixtures

These minimal JSON themes are synthetic fixtures modeled on the standard scope
families used by VS Code's built-in themes and popular external themes
(Dark+ / Light+, One Dark Pro, Tokyo Night, Nord, Night Owl, Monokai and
GitHub Light). The colors are representative of how those theme families map
standard scopes, not copies of the full theme files.

They exist so the offline test suite can verify that Nirqoba's access,
operational and binding/pointer keyword scopes resolve to distinct,
theme-provided colors without shipping palette overrides in the extension.
