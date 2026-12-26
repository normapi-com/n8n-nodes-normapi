import {
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IExecuteFunctions,
	type IHttpRequestOptions,
	type INodeExecutionData,
	type INodeProperties,
	type INodeType,
	type INodeTypeDescription,
	type JsonObject,
} from 'n8n-workflow';

/*
 * Programmatic rather than declarative: Create answers with a file (XML or PDF) whose name and
 * type come from the answer, Validate and Parse send a file's bytes with the type the file
 * itself shows, and Create with the user's own PDF sends a multipart body. A refusal carries
 * the fields to correct, which the node turns into the error n8n shows.
 */

const CREDENTIAL = 'normApiApi';

const LANGUAGE: INodeProperties = {
	displayName: 'Explanation Language',
	name: 'language',
	type: 'options',
	options: [
		{ name: 'English', value: 'en' },
		{ name: 'French', value: 'fr' },
		{ name: 'German', value: 'de' },
	],
	default: 'en',
	description: 'The language of the plain-language explanation that comes with every finding',
};

const CUSTOMER: INodeProperties = {
	displayName: 'Customer',
	name: 'customer',
	type: 'string',
	default: '',
	placeholder: 'tenant-42',
	description:
		'Your own reference for the customer this call is for, when your software serves several. NormAPI counts each customer apart and can hold each to a monthly ceiling.',
};

const RULES: INodeProperties = {
	displayName: 'Rules',
	name: 'rules',
	type: 'options',
	options: [
		{
			name: 'Automatic',
			value: 'auto',
			description:
				"Chosen by the invoice: KoSIT's German rules, or Peppol BIS for a Peppol invoice",
		},
		{
			name: 'France (FNFE-MPE)',
			value: 'france',
			description: 'For an invoice from a seller in France',
		},
		{ name: 'Peppol BIS Billing 3.0', value: 'peppol' },
	],
	default: 'auto',
};

const INPUT_TYPE: INodeProperties = {
	displayName: 'Input',
	name: 'inputType',
	type: 'options',
	options: [
		{
			name: 'File',
			value: 'binary',
			description: 'An XML file or a ZUGFeRD / Factur-X PDF from an earlier node',
		},
		{
			name: 'XML Text',
			value: 'text',
			description: 'The XML itself, e.g. from an AI agent or a mail body',
		},
	],
	default: 'binary',
	displayOptions: { show: { resource: ['invoice'], operation: ['validate', 'parse'] } },
};

const properties: INodeProperties[] = [
	{
		displayName: 'Resource',
		name: 'resource',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Invoice', value: 'invoice' },
			{ name: 'Rule', value: 'rule' },
		],
		default: 'invoice',
	},

	// ── Invoice ──────────────────────────────────────────────────────────────
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['invoice'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				action: 'Create an invoice',
				description:
					'Turn invoice data into an XRechnung, a ZUGFeRD PDF or a Peppol BIS invoice that passed the official rules',
			},
			{
				name: 'Parse',
				value: 'parse',
				action: 'Parse an invoice',
				description: 'Read a received XRechnung, ZUGFeRD or Factur-X invoice into data',
			},
			{
				name: 'Validate',
				value: 'validate',
				action: 'Validate an invoice',
				description:
					'Check an e-invoice against the official rules, with a plain-language explanation for every finding',
			},
		],
		default: 'validate',
	},

	// Create
	{
		displayName: 'Invoice (JSON)',
		name: 'invoice',
		type: 'json',
		required: true,
		default: '{\n  "number": "RE-2026-001"\n}',
		description:
			'The invoice data as NormAPI takes it: seller, buyer, lines and the rest, documented at normapi.com/en/docs. A refusal names the fields to correct.',
		displayOptions: { show: { resource: ['invoice'], operation: ['create'] } },
	},
	{
		displayName: 'Syntax',
		name: 'syntax',
		type: 'options',
		options: [
			{ name: 'UBL (XML)', value: 'ubl' },
			{ name: 'CII (XML)', value: 'cii' },
			{
				name: 'ZUGFeRD / Factur-X (PDF)',
				value: 'zugferd',
				description: 'A PDF with the XML inside',
			},
		],
		default: 'ubl',
		displayOptions: { show: { resource: ['invoice'], operation: ['create'] } },
	},
	{
		displayName: 'Profile',
		name: 'profile',
		type: 'options',
		options: [
			{
				name: 'XRechnung',
				value: 'xrechnung',
				description: 'For a German public-sector buyer; needs a Leitweg-ID',
			},
			{
				name: 'EN 16931',
				value: 'en16931',
				description: 'For a business buyer; no Leitweg-ID or electronic addresses needed',
			},
			{ name: 'Peppol BIS Billing 3.0', value: 'peppol', description: 'UBL only' },
			{ name: 'France', value: 'france', description: 'For a seller established in France' },
		],
		default: 'xrechnung',
		displayOptions: { show: { resource: ['invoice'], operation: ['create'] } },
	},
	{
		displayName: 'Put Output File in Field',
		name: 'binaryPropertyName',
		type: 'string',
		default: 'data',
		required: true,
		description: 'The binary field the created XML or PDF is written to',
		displayOptions: { show: { resource: ['invoice'], operation: ['create'] } },
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show: { resource: ['invoice'], operation: ['create'] } },
		options: [
			CUSTOMER,
			{
				displayName: 'Idempotency Key',
				name: 'idempotencyKey',
				type: 'string',
				default: '',
				description:
					'Strongly recommended, e.g. your order ID. n8n retries failed steps; with the same key a retry within 24 hours returns the same invoice instead of counting a second one.',
			},
			{ ...LANGUAGE, description: 'The language of the explanations in a refusal' },
			{
				displayName: 'Letterhead',
				name: 'letterhead',
				type: 'options',
				options: [
					{
						name: 'Automatic',
						value: 'auto',
						description: "The account's letterhead, when it has one",
					},
					{ name: 'None', value: 'none', description: "NormAPI's standard layout" },
				],
				default: 'auto',
				description: 'For a ZUGFeRD PDF',
			},
			{
				displayName: 'Own PDF Field',
				name: 'ownPdfBinaryPropertyName',
				type: 'string',
				default: '',
				placeholder: 'pdf',
				description:
					'For ZUGFeRD: the binary field holding your own PDF of the invoice. NormAPI embeds the XML in it and makes it a PDF/A-3 instead of printing its own page.',
			},
			{
				displayName: 'PDF Language',
				name: 'pdfLanguage',
				type: 'options',
				options: [
					{ name: 'English', value: 'en' },
					{ name: 'French', value: 'fr' },
					{ name: 'German', value: 'de' },
				],
				default: 'de',
				description: 'The language of the printed page of a ZUGFeRD PDF',
			},
		],
	},

	// Validate and Parse
	INPUT_TYPE,
	{
		displayName: 'Input File Field',
		name: 'binaryPropertyName',
		type: 'string',
		default: 'data',
		required: true,
		description: 'The binary field holding the XML or PDF',
		displayOptions: {
			show: { resource: ['invoice'], operation: ['validate', 'parse'], inputType: ['binary'] },
		},
	},
	{
		displayName: 'XML',
		name: 'xml',
		type: 'string',
		typeOptions: { rows: 6 },
		default: '',
		required: true,
		displayOptions: {
			show: { resource: ['invoice'], operation: ['validate', 'parse'], inputType: ['text'] },
		},
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show: { resource: ['invoice'], operation: ['validate'] } },
		options: [CUSTOMER, LANGUAGE, RULES],
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show: { resource: ['invoice'], operation: ['parse'] } },
		options: [
			CUSTOMER,
			{
				...LANGUAGE,
				description: 'The language of the explanations when the invoice is validated too',
			},
			{
				displayName: 'Validate Too',
				name: 'validate',
				type: 'boolean',
				default: false,
				description: 'Whether to check the invoice against the official rules in the same call',
			},
		],
	},

	// ── Rule ─────────────────────────────────────────────────────────────────
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['rule'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				action: 'Explain a rule',
				description: 'What a rule code such as BR-DE-15 means, why it fires and how to fix it',
			},
		],
		default: 'get',
	},
	{
		displayName: 'Rule Code',
		name: 'code',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'BR-DE-15',
		displayOptions: { show: { resource: ['rule'], operation: ['get'] } },
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: { show: { resource: ['rule'], operation: ['get'] } },
		options: [
			LANGUAGE,
			{
				...RULES,
				description: 'Which rule set the code belongs to, when it is not clear from the code',
			},
		],
	},
];

/** The API's answer, read whatever shape n8n handed it in. */
interface Answer {
	readonly status: number;
	readonly contentType: string;
	readonly header: (name: string) => string;
	readonly bytes: Buffer;
}

/** An answer of 400 or above, as RFC 9457 problem detail. */
interface Refusal {
	readonly kind: 'refusal';
	readonly problem: JsonObject;
	readonly status: number;
	readonly title: string;
}

interface Done {
	readonly kind: 'done';
	readonly item: INodeExecutionData;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toBuffer(body: unknown): Buffer {
	if (Buffer.isBuffer(body)) return body;
	if (body instanceof ArrayBuffer) return Buffer.from(body);
	if (ArrayBuffer.isView(body)) return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
	if (typeof body === 'string') return Buffer.from(body, 'utf8');
	if (body === undefined || body === null) return Buffer.alloc(0);
	return Buffer.from(JSON.stringify(body), 'utf8');
}

function readAnswer(response: unknown): Answer {
	const full = isRecord(response) ? response : {};
	const headers = isRecord(full.headers) ? full.headers : {};
	const header = (name: string): string => {
		const value = headers[name.toLowerCase()] ?? headers[name];
		if (Array.isArray(value)) return value.join(', ');
		return typeof value === 'string' ? value : '';
	};
	return {
		status: typeof full.statusCode === 'number' ? full.statusCode : 200,
		contentType: header('content-type'),
		header,
		bytes: toBuffer(full.body),
	};
}

function parseJson(answer: Answer): unknown {
	const text = answer.bytes.toString('utf8');
	try {
		return JSON.parse(text);
	} catch {
		return { title: `HTTP ${answer.status}`, status: answer.status, detail: text.slice(0, 500) };
	}
}

function toJsonObject(value: unknown): JsonObject {
	const object: JsonObject = {};
	if (!isRecord(value)) return object;
	for (const [key, entry] of Object.entries(value)) {
		// Whatever JSON.parse produced is JSON; this copies it into n8n's type.
		object[key] = JSON.parse(JSON.stringify(entry ?? null));
	}
	return object;
}

/** The refusal in an answer of 400 or above; null for any other answer. */
function refusalOf(answer: Answer): Refusal | null {
	if (answer.status < 400) return null;
	const problem = toJsonObject(parseJson(answer));
	if (problem.status === undefined) problem.status = answer.status;
	const title = typeof problem.title === 'string' ? problem.title : `HTTP ${answer.status}`;
	return { kind: 'refusal', problem, status: answer.status, title };
}

function jsonOf(answer: Answer): IDataObject {
	const body = parseJson(answer);
	if (Array.isArray(body)) return { items: JSON.parse(JSON.stringify(body)) };
	return toJsonObject(body);
}

function stringOption(options: Record<string, unknown>, name: string): string {
	const value = options[name];
	return typeof value === 'string' ? value.trim() : '';
}

/** A file's bytes as XML or PDF: by its first bytes first, then by its type and its name. */
function invoiceContentType(bytes: Buffer, mimeType: string, fileName: string): string {
	if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
	if (/pdf/i.test(mimeType) || /\.pdf$/i.test(fileName)) return 'application/pdf';
	return 'application/xml';
}

/** A file name from the invoice number: letters, digits, dots, dashes and underscores. */
function fileNameFor(invoice: unknown, extension: string): string {
	const number =
		isRecord(invoice) && typeof invoice.number === 'string' ? invoice.number.trim() : '';
	const safe = number
		.replace(/[^\w.-]+/g, '_')
		.replace(/^[._]+/, '')
		.slice(0, 100);
	return `${safe === '' ? 'invoice' : safe}.${extension}`;
}

function multipart(
	invoiceJson: string,
	pdf: Buffer,
	pdfName: string,
): { body: Buffer; contentType: string } {
	const boundary = `normapi-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
	const quotedName = pdfName.replace(/["\r\n]/g, '_');
	const body = Buffer.concat([
		Buffer.from(
			`--${boundary}\r\nContent-Disposition: form-data; name="invoice"\r\nContent-Type: application/json\r\n\r\n`,
		),
		Buffer.from(invoiceJson, 'utf8'),
		Buffer.from(
			`\r\n--${boundary}\r\nContent-Disposition: form-data; name="pdf"; filename="${quotedName}"\r\nContent-Type: application/pdf\r\n\r\n`,
		),
		pdf,
		Buffer.from(`\r\n--${boundary}--\r\n`),
	]);
	return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

export class NormApi implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'NormAPI',
		name: 'normApi',
		icon: { light: 'file:normapi.svg', dark: 'file:normapi.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Create, validate and read German and French e-invoices (XRechnung, ZUGFeRD, Factur-X, Peppol BIS) against the official rules',
		defaults: { name: 'NormAPI' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: CREDENTIAL, required: true }],
		properties,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];
		const credentials = await this.getCredentials(CREDENTIAL);
		const base = (
			typeof credentials.baseUrl === 'string' && credentials.baseUrl.trim() !== ''
				? credentials.baseUrl.trim()
				: 'https://api.normapi.de'
		).replace(/\/+$/, '');

		const call = async (request: IHttpRequestOptions): Promise<Answer> =>
			readAnswer(
				await this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL, {
					...request,
					encoding: 'arraybuffer',
					returnFullResponse: true,
					ignoreHttpStatusErrors: true,
				}),
			);

		const runItem = async (i: number): Promise<Done | Refusal> => {
			const resource = this.getNodeParameter('resource', i);
			const operation = this.getNodeParameter('operation', i);
			const rawOptions = this.getNodeParameter('options', i, {});
			const options = isRecord(rawOptions) ? rawOptions : {};
			const headers: IDataObject = {};
			const language = stringOption(options, 'language');
			if (language !== '') headers['Accept-Language'] = language;
			const customer = stringOption(options, 'customer');
			if (customer !== '') headers['X-Normapi-Customer'] = customer;

			if (resource === 'rule' && operation === 'get') {
				const code = String(this.getNodeParameter('code', i)).trim();
				if (code === '') {
					throw new NodeOperationError(this.getNode(), 'Rule Code is empty', { itemIndex: i });
				}
				const rules = stringOption(options, 'rules');
				const answer = await call({
					method: 'GET',
					url: `${base}/v1/rules/${encodeURIComponent(code)}`,
					headers,
					qs: rules === '' || rules === 'auto' ? {} : { rules },
				});
				return (
					refusalOf(answer) ?? {
						kind: 'done',
						item: { json: jsonOf(answer), pairedItem: { item: i } },
					}
				);
			}

			if (resource === 'invoice' && (operation === 'validate' || operation === 'parse')) {
				let bytes: Buffer;
				let contentType = 'application/xml';
				if (this.getNodeParameter('inputType', i, 'binary') === 'text') {
					bytes = Buffer.from(String(this.getNodeParameter('xml', i)), 'utf8');
				} else {
					const property = String(this.getNodeParameter('binaryPropertyName', i, 'data'));
					const file = this.helpers.assertBinaryData(i, property);
					bytes = await this.helpers.getBinaryDataBuffer(i, property);
					contentType = invoiceContentType(bytes, file.mimeType ?? '', file.fileName ?? '');
				}
				headers['Content-Type'] = contentType;
				const qs: IDataObject = {};
				if (operation === 'validate') {
					const rules = stringOption(options, 'rules');
					if (rules !== '' && rules !== 'auto') qs.rules = rules;
				} else if (options.validate === true) {
					qs.validate = 'true';
				}
				const answer = await call({
					method: 'POST',
					url: `${base}/v1/${operation}`,
					headers,
					qs,
					body: bytes,
				});
				return (
					refusalOf(answer) ?? {
						kind: 'done',
						item: { json: jsonOf(answer), pairedItem: { item: i } },
					}
				);
			}

			if (resource === 'invoice' && operation === 'create') {
				const raw = this.getNodeParameter('invoice', i);
				let invoice: unknown = raw;
				if (typeof raw === 'string') {
					try {
						invoice = JSON.parse(raw);
					} catch (error) {
						throw new NodeOperationError(this.getNode(), 'Invoice (JSON) is not valid JSON', {
							itemIndex: i,
							description: error instanceof Error ? error.message : undefined,
						});
					}
				}
				if (!isRecord(invoice)) {
					throw new NodeOperationError(this.getNode(), 'Invoice (JSON) must be a JSON object', {
						itemIndex: i,
					});
				}
				const syntax = String(this.getNodeParameter('syntax', i, 'ubl'));
				const profile = String(this.getNodeParameter('profile', i, 'xrechnung'));
				const qs: IDataObject = { syntax, profile };
				const pdfLanguage = stringOption(options, 'pdfLanguage');
				if (pdfLanguage !== '') qs.pdfLanguage = pdfLanguage;
				const letterhead = stringOption(options, 'letterhead');
				if (letterhead !== '') qs.letterhead = letterhead;
				const idempotencyKey = stringOption(options, 'idempotencyKey');
				if (idempotencyKey !== '') headers['Idempotency-Key'] = idempotencyKey;

				const invoiceJson = JSON.stringify(invoice);
				let body: Buffer | string = invoiceJson;
				headers['Content-Type'] = 'application/json';
				const ownPdf = stringOption(options, 'ownPdfBinaryPropertyName');
				if (ownPdf !== '') {
					if (syntax !== 'zugferd') {
						throw new NodeOperationError(
							this.getNode(),
							'Your own PDF can carry only a ZUGFeRD invoice: choose the syntax ZUGFeRD / Factur-X (PDF)',
							{ itemIndex: i },
						);
					}
					const file = this.helpers.assertBinaryData(i, ownPdf);
					const form = multipart(
						invoiceJson,
						await this.helpers.getBinaryDataBuffer(i, ownPdf),
						file.fileName ?? 'invoice.pdf',
					);
					body = form.body;
					headers['Content-Type'] = form.contentType;
				}

				const answer = await call({
					method: 'POST',
					url: `${base}/v1/invoices`,
					headers,
					qs,
					body,
				});
				const refusal = refusalOf(answer);
				if (refusal !== null) return refusal;
				const isPdf = /pdf/i.test(answer.contentType);
				const fileName = fileNameFor(invoice, isPdf ? 'pdf' : 'xml');
				const mimeType = isPdf ? 'application/pdf' : 'application/xml';
				const property = String(this.getNodeParameter('binaryPropertyName', i, 'data'));
				const ignored = answer
					.header('x-normapi-ignored-fields')
					.split(',')
					.map((field) => field.trim())
					.filter((field) => field !== '');
				const json: IDataObject = { fileName, mimeType, syntax, profile };
				if (ignored.length > 0) json.ignoredFields = ignored;
				const letterheadUsed = answer.header('x-normapi-letterhead');
				if (letterheadUsed !== '') json.letterhead = letterheadUsed;
				return {
					kind: 'done',
					item: {
						json,
						pairedItem: { item: i },
						binary: {
							[property]: await this.helpers.prepareBinaryData(answer.bytes, fileName, mimeType),
						},
					},
				};
			}

			throw new NodeOperationError(
				this.getNode(),
				`Unknown operation ${String(operation)} for ${String(resource)}`,
				{ itemIndex: i },
			);
		};

		for (let i = 0; i < items.length; i++) {
			let result: Done | Refusal;
			try {
				result = await runItem(i);
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: error instanceof Error ? error.message : String(error) },
						pairedItem: { item: i },
					});
					continue;
				}
				// A NodeOperationError comes back as it is; anything else, such as a network
				// failure, is the API's.
				if (error instanceof NodeOperationError) {
					throw new NodeOperationError(this.getNode(), error, { itemIndex: i });
				}
				throw new NodeApiError(
					this.getNode(),
					{ message: error instanceof Error ? error.message : String(error) },
					{ itemIndex: i },
				);
			}
			if (result.kind === 'done') {
				returnData.push({ ...result.item, pairedItem: { item: i } });
				continue;
			}
			if (this.continueOnFail()) {
				returnData.push({
					json: { error: result.title, ...result.problem },
					pairedItem: { item: i },
				});
				continue;
			}
			throw new NodeApiError(this.getNode(), result.problem, {
				message: result.title,
				description: typeof result.problem.detail === 'string' ? result.problem.detail : undefined,
				httpCode: String(result.status),
				itemIndex: i,
			});
		}
		return [returnData];
	}
}
