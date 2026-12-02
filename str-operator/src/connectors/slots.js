export const CONNECTORS = [
  {
    vendor: "hospitable",
    secret: "HOSPITABLE_API_KEY",
    instructions:
      "Hospitable stays empty in this pass. When a connector is built, you connect your own read-only key in the secret store. Nothing is pulled, and no guest message is sent.",
  },
  {
    vendor: "pricelabs",
    secret: "PRICELABS_API_KEY",
    instructions:
      "PriceLabs is the comp slot. It is empty in this pass. No live call is made, even if a key is already stored. Pricing suggestions are read-only later, and this tool never sets a rate.",
  },
  {
    vendor: "touchstay",
    secret: "TOUCHSTAY_API_KEY",
    instructions:
      "Touchstay stays empty in this pass. Guidebook content is not pulled. You will connect your own key later.",
  },
];

export function connectorStatus(env) {
  return CONNECTORS.map((connector) => ({
    vendor: connector.vendor,
    status: "disconnected",
    read_only: true,
    live: false,
    instructions: connector.instructions,
    key_configured: Boolean(env?.[connector.secret] && String(env[connector.secret]).trim()),
  }));
}

export function priceLabsComps() {
  return {
    source: "pricelabs",
    connected: false,
    live: false,
    comps: [],
    message: "PriceLabs comp slot is empty. No live connector is built.",
  };
}
