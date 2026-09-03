# LeafSearch

English | [한국어](README.ko.md)

LeafSearch is a lightweight navigator for Obsidian. Quickly find and jump to files, folders, and open tabs from a single search modal. Unified search prioritizes open tabs that match your query, while folder search reveals the selected folder directly in the File Explorer. All searching and indexing happen locally, with no network access.

## Features

On desktop, switch between unified search and folder search with the `Tab` key inside the search modal; on mobile, use the `Files`/`Folders` segmented control. You can choose the default mode in the settings.

- **Unified search**: Searches Markdown notes by filename, frontmatter `title` and `aliases`, headings, path, and body content. Matching frontmatter values appear in the result context. With an empty query, the modal shows recently opened files.
- **Folder search**: Searches vault folders and, once selected, expands the chosen folder in the File Explorer, scrolls it to the center of the view, and selects it.
- **Open tab switching**: Searches only the Markdown tabs you currently have open. When the same file is open in multiple tabs, each tab appears as a separate result, and an empty query sorts them by most recently used.
- **Korean IME support**: Search and keyboard navigation keep working reliably even while composing Korean text.

The plugin provides the following commands. No default hotkeys are assigned, so feel free to bind your own in the settings.

| Command | Description |
|---|---|
| `LeafSearch: Open` | Opens the search modal in the default search mode |
| `LeafSearch: Open alternate mode` | Opens the search modal in a mode other than the default |
| `LeafSearch: Switch tab` | Opens a modal that searches only open Markdown tabs |
| `LeafSearch: Reveal active file in center of explorer` | Reveals the active file in the center of the File Explorer |

## Manual Installation

1. Download the three files from the latest release (`main.js`, `manifest.json`, and `styles.css`) on the [releases page](https://github.com/shipitlater/obsidian-leaf-search/releases).
2. Create a `<vault>/.obsidian/plugins/leaf-search` directory inside your vault and copy all downloaded files into it.
3. Enable LeafSearch under Settings > Community plugins in Obsidian.

## Development and Contributing

If you have Node.js and npm installed, you can set up a development environment by installing dependencies and starting a watch-mode build.

```bash
npm install
npm run dev
```

The main npm scripts are as follows.

| Script | Description |
|---|---|
| `npm run build` | Production build (generates `dist/main.js`) |
| `npm run dev` | Watch build that rebuilds on changes |
| `npm run lint` | ESLint code checks |
| `npm run test:run` | Runs the full Vitest suite |

Please report bugs and feature suggestions on [Issues](https://github.com/shipitlater/obsidian-leaf-search/issues). For code contributions, fork the repository and submit a Pull Request. Before sending a Pull Request, please make sure lint and tests pass.

## License

This project is distributed under the [MIT](LICENSE) license.
