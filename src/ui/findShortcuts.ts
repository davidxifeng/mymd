
/** Match the platform's document find conventions in both menus and key bindings. */
export function findShortcuts() {
  return {
    open: "mod+f",
    next: "mod+g",
    previous: "mod+shift+g",
  };
}

export type FindAction = "open" | "next" | "previous";
export type FindRequest = { id: number; action: FindAction };
