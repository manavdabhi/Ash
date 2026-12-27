// Asks for a file's password on the card.

import { create } from "zustand";

export const usePassword = create<{ ask: { name: string; again: boolean; answer: (p: string | null) => void } | null }>(() => ({ ask: null }));

export const askPassword = (name: string, again: boolean) =>
  new Promise<string | null>((ok) => {
    usePassword.setState({
      ask: {
        name,
        again,
        answer: (p) => {
          usePassword.setState({ ask: null });
          ok(p);
        },
      },
    });
  });
