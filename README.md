# n8n-nodes-normapi

An [n8n](https://n8n.io) community node for [NormAPI](https://normapi.com): create, validate and read German and French e-invoices — XRechnung (UBL and CII), ZUGFeRD / Factur-X PDFs, EN 16931 and Peppol BIS Billing 3.0 — against the official rules (KoSIT, FNFE-MPE, OpenPeppol). Every business-rule finding comes with a plain-language explanation in German, English or French.

## Installation

In self-hosted n8n: **Instance settings → Community nodes → Install**, then enter `n8n-nodes-normapi`. See n8n's [community nodes guide](https://docs.n8n.io/integrations/community-nodes/installation/).

From n8n 3.0 on, community nodes that n8n has not verified are off by default: set `N8N_UNVERIFIED_PACKAGES_ENABLED=true` on the instance first ([n8n 3.0 breaking changes](https://docs.n8n.io/changelog/v30-breaking-changes)). n8n Cloud offers only verified nodes, so this node is not available there yet.

## Credentials

Create an API key in the [NormAPI dashboard](https://normapi.com/konto) and add it as a **NormAPI API** credential. The free plan includes 50 created invoices a month, without a card. Validating and parsing invoices is not counted.

## Operations

**Invoice**

- **Create** — turns invoice data (JSON) into a validated e-invoice and returns it as a file: UBL or CII XML, or a ZUGFeRD / Factur-X PDF. Choose the profile by the buyer: XRechnung for a German public-sector buyer, EN 16931 for a business, Peppol BIS, or France for a seller established in France. Options: Idempotency Key (recommended, e.g. your order ID: a retry within 24 hours returns the same invoice), Customer (your own reference when your software serves several companies), PDF Language, Letterhead, and your own PDF to carry a ZUGFeRD invoice.
- **Validate** — checks an XML file or a ZUGFeRD / Factur-X PDF, or XML given as text, against the official rules and returns the verdict with every finding explained.
- **Parse** — reads a received invoice into JSON in the same shape Create takes, with the totals as the document states them and every value it could not carry listed in `notMapped`. Optionally validates it in the same call.

**Rule**

- **Get** — explains a rule code such as `BR-DE-15`: what it means, why it fires and how to fix it.

A refused invoice stops the workflow with the fields to correct, e.g. `buyerReference (BR-DE-15)`. With **On Error → Continue**, the refusal becomes an item carrying the whole answer, findings included.

The node can be used as a tool by n8n's AI Agent; Validate and Parse take XML as text for that purpose.

## Compatibility

Built with `@n8n/node-cli` 1.7 against `n8n-workflow` 3.7. Tested on n8n 3.7.

## Resources

- [NormAPI documentation](https://normapi.com/en/docs)
- [The request fields of Create](https://normapi.com/en/docs)
- [n8n community nodes](https://docs.n8n.io/integrations/community-nodes/)

## Privacy

Invoices are processed in memory and never stored. NormAPI sends no invoice anywhere: not to the recipient, a portal or the Peppol network.

## License

[MIT](LICENSE)
