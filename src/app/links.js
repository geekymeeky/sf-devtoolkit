// Public links. Feedback goes through GitHub; DevToolkit sends nothing on its own.
export const REPO_URL = 'https://github.com/geekymeeky/sf-devtoolkit';
export const DOCS_URL = 'https://geekymeeky.github.io/sf-devtoolkit/';
export const FEEDBACK_URL = `${REPO_URL}/issues/new/choose`;
export const ROADMAP_URL = `${DOCS_URL}roadmap.html`;
export const CHANGELOG_URL = `${REPO_URL}/blob/main/CHANGELOG.md`;

export function extensionVersion() {
  try {
    return chrome.runtime.getManifest().version;
  } catch {
    return '';
  }
}
