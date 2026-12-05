export function InboxList() {
  const deletion = useDeleteFacade();
  return <ul data-pending={deletion.pending} />;
}

function useDeleteFacade() {
  return { pending: false };
}
