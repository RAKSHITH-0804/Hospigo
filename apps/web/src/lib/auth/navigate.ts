/** Full page reload (all server data re-fetched). One place so tests can replace it. */
export function reloadPage(): void {
  window.location.reload();
}

/** Go to another address with a normal page load. One place so tests can replace it. */
export function goToAddress(address: string): void {
  window.location.assign(address);
}
