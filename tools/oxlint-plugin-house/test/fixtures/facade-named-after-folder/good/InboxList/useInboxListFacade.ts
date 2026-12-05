import { useInboxDelete } from "./useInboxDelete";

export function useInboxListFacade() {
  const deletion = useInboxDelete();
  return { deletion };
}
