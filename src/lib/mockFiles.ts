// Demo files and boards for the browser preview.

export function createMockFiles(_emit: (event: string, payload: unknown) => void, log: (line: string) => void) {
  const boards = new Map<string, string>(JSON.parse(localStorage.getItem("mock.boards") ?? "[]"));
  let order: string[] = JSON.parse(localStorage.getItem("mock.order") ?? "[]");
  const keep = () => {
    localStorage.setItem("mock.boards", JSON.stringify([...boards]));
    localStorage.setItem("mock.order", JSON.stringify(order));
  };
  const saved: { name: string; bytes: Uint8Array }[] = [];
  (window as never as { __saved: typeof saved }).__saved = saved;
  return {
    send: async (cmd: string, bytes: Uint8Array, about: Record<string, string>): Promise<unknown> => {
      log(`${cmd}:${about.name ?? about.id}:${bytes.length}`);
      saved.push({ name: about.name ?? about.id, bytes });
      return about.name ?? null;
    },
    call: async (cmd: string, a: Record<string, never>): Promise<{ handled: boolean; value?: unknown }> => {
      const ok = (value?: unknown) => ({ handled: true, value });
      switch (cmd) {
        case "boards_list":
          return ok([...order.filter((o) => boards.has(o)), ...[...boards.keys()].filter((k) => !order.includes(k))].map((k) => boards.get(k)));
        case "board_save":
          boards.set(a.id, a.text);
          keep();
          return ok();
        case "board_delete":
          boards.delete(a.id);
          keep();
          return ok();
        case "boards_order":
          order = a.ids;
          keep();
          return ok();
        default:
          return { handled: false };
      }
    },
  };
}
