import { useState } from "react";

export function useInboxDelete() {
  const [pending, setPending] = useState(false);
  return { pending, setPending };
}
