const keys = { layout: "bcr.reader.shelf.layout", start: "bcr.reader.start" };

export function shelfPreference(name: keyof typeof keys) {
  try {
    return localStorage.getItem(keys[name]);
  } catch {
    return null;
  }
}

export function saveShelfPreference(name: keyof typeof keys, value: string) {
  try {
    localStorage.setItem(keys[name], value);
  } catch {
    // Private browsing may only allow a session-local choice.
  }
}
