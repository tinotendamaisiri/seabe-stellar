/** What the Seabe app on a phone lets this page do. See MainActivity.java and Phone.swift. */
type Bridge = {
  /** Only the app on an iPhone says what it is. */
  kind?: "iPhone";
  isAllowed(): boolean;
  openSettings(): void;
  isCounting(): boolean;
  openCounter(): void;
  isConnected(pot: number): boolean;
  connect(pot: number, key: string): void;
  report(): void;
  accounts(): string;
  openAccount(app: string): void;
};

declare global {
  interface Window {
    SeabePhone?: Bridge;
  }
  interface WindowEventMap {
    /** The person came back to the app, perhaps from the phone's settings. */
    "seabe-phone": Event;
    /** A report was sent. The detail is what went wrong, if anything did. */
    "seabe-reported": CustomEvent<string>;
  }
}

export const phone = () => (typeof window === "undefined" ? undefined : window.SeabePhone);
