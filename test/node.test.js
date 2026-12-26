// Runtime tests: these run the COMPILED node and credential from dist/, the same files the
// package publishes, against a stand-in for n8n's IExecuteFunctions that records every request.
// `npm test` builds first.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const DIST = path.join(__dirname, '..', 'dist');
const NODE = path.join(DIST, 'nodes', 'NormApi', 'NormApi.node.js');
const CREDENTIAL = path.join(DIST, 'credentials', 'NormApiApi.credentials.js');

test('dist is built (run `npm run build` first)', () => {
	assert.ok(fs.existsSync(NODE), `missing ${NODE}`);
	assert.ok(fs.existsSync(CREDENTIAL), `missing ${CREDENTIAL}`);
});

const { NormApi } = require(NODE);
const { NormApiApi } = require(CREDENTIAL);

const XML = '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"/>';
const VERDICT = { acceptable: true, scenario: 'XRechnung 3.0 (UBL)', findings: [] };

function json(body, status = 200, headers = {}) {
	return {
		statusCode: status,
		headers: { 'content-type': 'application/json', ...headers },
		body: Buffer.from(JSON.stringify(body)),
	};
}

function problem(body, headers = {}) {
	return {
		statusCode: body.status,
		headers: { 'content-type': 'application/problem+json', ...headers },
		body: Buffer.from(JSON.stringify(body)),
	};
}

/**
 * A stand-in for IExecuteFunctions: one input item, the node's parameters by name, and the
 * answer the API gives. Records each request as the node hands it to n8n.
 */
function run({ params, binary, response, continueOnFail = false }) {
	const requests = [];
	const ctx = {
		getInputData: () => [{ json: {}, ...(binary ? { binary } : {}) }],
		getNodeParameter: (name, _index, fallback) =>
			Object.prototype.hasOwnProperty.call(params, name) ? params[name] : fallback,
		getNode: () => ({ name: 'NormAPI', type: 'n8n-nodes-normapi.normApi', typeVersion: 1 }),
		continueOnFail: () => continueOnFail,
		getCredentials: async () => ({ apiKey: 'nk_test_x', baseUrl: 'https://api.example.test' }),
		helpers: {
			httpRequestWithAuthentication: async (name, options) => {
				requests.push({ credential: name, ...options });
				return typeof response === 'function' ? response(options) : response;
			},
			assertBinaryData: (_index, property) => {
				const data = binary?.[property];
				if (!data) throw new Error(`no binary property "${property}"`);
				return data;
			},
			getBinaryDataBuffer: async (_index, property) => Buffer.from(binary[property].data, 'base64'),
			prepareBinaryData: async (buffer, fileName, mimeType) => ({
				data: Buffer.from(buffer).toString('base64'),
				fileName,
				mimeType,
			}),
		},
	};
	return {
		requests,
		output: () => NormApi.prototype.execute.call(ctx),
	};
}

function file(text, fileName, mimeType) {
	return { data: Buffer.from(text).toString('base64'), fileName, mimeType };
}

// ── The credential ─────────────────────────────────────────────────────────

test('the credential sends the key as a Bearer token to the production API', () => {
	const credential = new NormApiApi();
	assert.equal(credential.name, 'normApiApi');
	assert.equal(
		credential.authenticate.properties.headers.Authorization,
		'=Bearer {{$credentials.apiKey}}',
	);
	const baseUrl = credential.properties.find((p) => p.name === 'baseUrl');
	assert.equal(baseUrl.default, 'https://api.normapi.de');
});

test('the credential is tested against GET /v1/customers, which needs a key', () => {
	const { request } = new NormApiApi().test;
	assert.equal(request.method, 'GET');
	assert.equal(request.url, '/v1/customers');
	assert.equal(request.baseURL, '={{$credentials.baseUrl}}');
});

// ── The node's description ────────────────────────────────────────────────

test('the node needs the credential, can be an AI tool and ships its icon and codex', () => {
	const { description } = new NormApi();
	assert.equal(description.name, 'normApi');
	assert.deepEqual(description.credentials, [{ name: 'normApiApi', required: true }]);
	assert.equal(description.usableAsTool, true);
	assert.deepEqual(description.icon, { light: 'file:normapi.svg', dark: 'file:normapi.dark.svg' });
	for (const icon of ['normapi.svg', 'normapi.dark.svg']) {
		assert.ok(fs.existsSync(path.join(DIST, 'nodes', 'NormApi', icon)), icon);
	}
	const codex = JSON.parse(
		fs.readFileSync(path.join(DIST, 'nodes', 'NormApi', 'NormApi.node.json'), 'utf8'),
	);
	assert.equal(codex.node, 'n8n-nodes-normapi.normApi');
});

test('the node offers the four operations: create, validate and parse an invoice, explain a rule', () => {
	const { properties } = new NormApi().description;
	const operations = properties
		.filter((p) => p.name === 'operation')
		.flatMap((p) => p.options.map((o) => `${p.displayOptions.show.resource[0]}:${o.value}`));
	assert.deepEqual(operations.sort(), [
		'invoice:create',
		'invoice:parse',
		'invoice:validate',
		'rule:get',
	]);
});

// ── Validate ──────────────────────────────────────────────────────────────

test('validate sends the XML file as it is and returns the verdict', async () => {
	const { requests, output } = run({
		params: {
			resource: 'invoice',
			operation: 'validate',
			inputType: 'binary',
			binaryPropertyName: 'data',
			options: {},
		},
		binary: { data: file(XML, 'rechnung.xml', 'application/xml') },
		response: json(VERDICT),
	});
	const [[item]] = await output();
	assert.equal(requests.length, 1);
	const [request] = requests;
	assert.equal(request.credential, 'normApiApi');
	assert.equal(request.method, 'POST');
	assert.equal(request.url, 'https://api.example.test/v1/validate');
	assert.equal(request.headers['Content-Type'], 'application/xml');
	assert.equal(Buffer.from(request.body).toString('utf8'), XML);
	assert.equal(request.qs?.rules, undefined);
	assert.deepEqual(item.json, VERDICT);
	assert.deepEqual(item.pairedItem, { item: 0 });
});

test('validate sends a PDF as a PDF, known by its first bytes, its type or its name', async () => {
	for (const [content, fileName, mimeType] of [
		['%PDF-1.7', 'anhang.bin', 'application/octet-stream'],
		['…', 'scan', 'application/pdf'],
		['…', 'rechnung.PDF', 'application/octet-stream'],
	]) {
		const { requests, output } = run({
			params: {
				resource: 'invoice',
				operation: 'validate',
				inputType: 'binary',
				binaryPropertyName: 'data',
				options: {},
			},
			binary: { data: file(content, fileName, mimeType) },
			response: json(VERDICT),
		});
		await output();
		assert.equal(requests[0].headers['Content-Type'], 'application/pdf', `${fileName} ${mimeType}`);
	}
});

test('validate takes XML as text too, so an AI agent can call it without a file', async () => {
	const { requests, output } = run({
		params: {
			resource: 'invoice',
			operation: 'validate',
			inputType: 'text',
			xml: XML,
			options: {},
		},
		response: json(VERDICT),
	});
	await output();
	assert.equal(requests[0].headers['Content-Type'], 'application/xml');
	assert.equal(Buffer.from(requests[0].body).toString('utf8'), XML);
});

test('validate passes the rules, the language and the customer it was given', async () => {
	const { requests, output } = run({
		params: {
			resource: 'invoice',
			operation: 'validate',
			inputType: 'text',
			xml: XML,
			options: { rules: 'peppol', language: 'en', customer: 'tenant-42' },
		},
		response: json(VERDICT),
	});
	await output();
	assert.deepEqual(requests[0].qs, { rules: 'peppol' });
	assert.equal(requests[0].headers['Accept-Language'], 'en');
	assert.equal(requests[0].headers['X-Normapi-Customer'], 'tenant-42');
});

// ── Parse ─────────────────────────────────────────────────────────────────

test('parse reads a received invoice into JSON, and validates it when asked', async () => {
	const parsed = { syntax: 'ubl', profile: 'xrechnung', invoice: { number: 'R-1' }, notMapped: [] };
	const { requests, output } = run({
		params: {
			resource: 'invoice',
			operation: 'parse',
			inputType: 'binary',
			binaryPropertyName: 'data',
			options: { validate: true },
		},
		binary: { data: file(XML, 'eingang.xml', 'text/xml') },
		response: json(parsed),
	});
	const [[item]] = await output();
	assert.equal(requests[0].url, 'https://api.example.test/v1/parse');
	assert.equal(requests[0].method, 'POST');
	assert.deepEqual(requests[0].qs, { validate: 'true' });
	assert.deepEqual(item.json, parsed);
});

// ── Create ────────────────────────────────────────────────────────────────

const INVOICE = { number: 'RE-2026-17', issueDate: '2026-12-26', lines: [] };

test('create sends the invoice as JSON and returns the XML as a file named by its number', async () => {
	const { requests, output } = run({
		params: {
			resource: 'invoice',
			operation: 'create',
			invoice: JSON.stringify(INVOICE),
			syntax: 'cii',
			profile: 'en16931',
			binaryPropertyName: 'data',
			options: { idempotencyKey: 'order-17' },
		},
		response: {
			statusCode: 200,
			headers: {
				'content-type': 'application/xml',
				'x-normapi-ignored-fields': 'colour, seller.mood',
			},
			body: Buffer.from(XML),
		},
	});
	const [[item]] = await output();
	const [request] = requests;
	assert.equal(request.url, 'https://api.example.test/v1/invoices');
	assert.equal(request.method, 'POST');
	assert.deepEqual(request.qs, { syntax: 'cii', profile: 'en16931' });
	assert.equal(request.headers['Content-Type'], 'application/json');
	assert.equal(request.headers['Idempotency-Key'], 'order-17');
	assert.deepEqual(JSON.parse(request.body), INVOICE);
	assert.equal(request.encoding, 'arraybuffer');
	assert.equal(item.binary.data.fileName, 'RE-2026-17.xml');
	assert.equal(item.binary.data.mimeType, 'application/xml');
	assert.equal(Buffer.from(item.binary.data.data, 'base64').toString('utf8'), XML);
	assert.equal(item.json.fileName, 'RE-2026-17.xml');
	assert.deepEqual(item.json.ignoredFields, ['colour', 'seller.mood']);
});

test('create takes the invoice as an object too, from an expression', async () => {
	const { requests, output } = run({
		params: {
			resource: 'invoice',
			operation: 'create',
			invoice: INVOICE,
			syntax: 'ubl',
			profile: 'xrechnung',
			binaryPropertyName: 'data',
			options: {},
		},
		response: {
			statusCode: 200,
			headers: { 'content-type': 'application/xml' },
			body: Buffer.from(XML),
		},
	});
	await output();
	assert.deepEqual(JSON.parse(requests[0].body), INVOICE);
});

test('create returns a ZUGFeRD invoice as a PDF, in the language and on the letterhead asked for', async () => {
	const { requests, output } = run({
		params: {
			resource: 'invoice',
			operation: 'create',
			invoice: INVOICE,
			syntax: 'zugferd',
			profile: 'en16931',
			binaryPropertyName: 'invoice',
			options: { pdfLanguage: 'en', letterhead: 'none', customer: 'tenant-42' },
		},
		response: {
			statusCode: 200,
			headers: { 'content-type': 'application/pdf' },
			body: Buffer.from('%PDF-1.7'),
		},
	});
	const [[item]] = await output();
	assert.deepEqual(requests[0].qs, {
		syntax: 'zugferd',
		profile: 'en16931',
		pdfLanguage: 'en',
		letterhead: 'none',
	});
	assert.equal(requests[0].headers['X-Normapi-Customer'], 'tenant-42');
	assert.equal(item.binary.invoice.fileName, 'RE-2026-17.pdf');
	assert.equal(item.binary.invoice.mimeType, 'application/pdf');
});

test("create embeds the invoice in the user's own PDF, sent as multipart", async () => {
	const { requests, output } = run({
		params: {
			resource: 'invoice',
			operation: 'create',
			invoice: INVOICE,
			syntax: 'zugferd',
			profile: 'en16931',
			binaryPropertyName: 'data',
			options: { ownPdfBinaryPropertyName: 'pdf' },
		},
		binary: { pdf: file('%PDF-1.7 own', 'own.pdf', 'application/pdf') },
		response: {
			statusCode: 200,
			headers: { 'content-type': 'application/pdf' },
			body: Buffer.from('%PDF-1.7'),
		},
	});
	await output();
	const { body, headers } = requests[0];
	// Built by the node itself: n8n's request helper knows the form-data package's forms, not
	// the global FormData, and the body must reach the API the same on every n8n version.
	const boundary = /^multipart\/form-data; boundary=(\S+)$/.exec(headers['Content-Type'])?.[1];
	assert.ok(boundary, headers['Content-Type']);
	assert.ok(Buffer.isBuffer(body));
	const parts = body
		.toString('latin1')
		.split(`--${boundary}`)
		.slice(1, -1)
		.map((part) => {
			const [head, ...rest] = part.split('\r\n\r\n');
			return { head, content: rest.join('\r\n\r\n').replace(/\r\n$/, '') };
		});
	assert.equal(parts.length, 2);
	const invoice = parts.find((part) => part.head.includes('name="invoice"'));
	const pdf = parts.find((part) => part.head.includes('name="pdf"'));
	assert.match(invoice.head, /Content-Type: application\/json/);
	assert.deepEqual(JSON.parse(invoice.content), INVOICE);
	assert.match(pdf.head, /filename="own\.pdf"/);
	assert.match(pdf.head, /Content-Type: application\/pdf/);
	assert.equal(pdf.content, '%PDF-1.7 own');
	assert.ok(body.toString('latin1').endsWith(`--${boundary}--\r\n`));
});

test('create refuses an own PDF for an XML syntax before calling the API', async () => {
	const { requests, output } = run({
		params: {
			resource: 'invoice',
			operation: 'create',
			invoice: INVOICE,
			syntax: 'ubl',
			profile: 'xrechnung',
			binaryPropertyName: 'data',
			options: { ownPdfBinaryPropertyName: 'pdf' },
		},
		binary: { pdf: file('%PDF-1.7', 'own.pdf', 'application/pdf') },
		response: json({}),
	});
	await assert.rejects(
		output,
		(error) => error.constructor.name === 'NodeOperationError' && /ZUGFeRD/.test(error.message),
	);
	assert.equal(requests.length, 0);
});

test('create refuses invoice text that is not JSON before calling the API', async () => {
	const { requests, output } = run({
		params: {
			resource: 'invoice',
			operation: 'create',
			invoice: '{ number: ',
			syntax: 'ubl',
			profile: 'xrechnung',
			binaryPropertyName: 'data',
			options: {},
		},
		response: json({}),
	});
	await assert.rejects(output, (error) => error.constructor.name === 'NodeOperationError');
	assert.equal(requests.length, 0);
});

// ── Rule ──────────────────────────────────────────────────────────────────

test('rule get explains a rule code in the language asked for', async () => {
	const explanation = { code: 'BR-DE-15', meaning: '…', fix: '…' };
	const { requests, output } = run({
		params: {
			resource: 'rule',
			operation: 'get',
			code: ' BR-DE-15 ',
			options: { language: 'fr', rules: 'france' },
		},
		response: json(explanation),
	});
	const [[item]] = await output();
	assert.equal(requests[0].method, 'GET');
	assert.equal(requests[0].url, 'https://api.example.test/v1/rules/BR-DE-15');
	assert.deepEqual(requests[0].qs, { rules: 'france' });
	assert.equal(requests[0].headers['Accept-Language'], 'fr');
	assert.deepEqual(item.json, explanation);
});

// ── Refusals ──────────────────────────────────────────────────────────────

const REFUSAL = {
	type: 'https://normapi.de/probleme/invoice-not-permitted',
	title: 'Invoice not permitted',
	status: 422,
	detail: 'The invoice breaks 1 rule. Fields to correct: buyerReference (BR-DE-15).',
	rulesetVersion: 'v2026-08-31',
	findings: [{ code: 'BR-DE-15', severity: 'error', fields: ['buyerReference'] }],
};

test('a refusal stops the workflow with the API title and the fields to correct', async () => {
	const { output } = run({
		params: {
			resource: 'invoice',
			operation: 'create',
			invoice: INVOICE,
			syntax: 'ubl',
			profile: 'xrechnung',
			binaryPropertyName: 'data',
			options: {},
		},
		response: problem(REFUSAL),
	});
	await assert.rejects(output, (error) => {
		assert.equal(error.constructor.name, 'NodeApiError');
		assert.match(error.message, /Invoice not permitted/);
		assert.match(error.description, /buyerReference \(BR-DE-15\)/);
		assert.equal(String(error.httpCode), '422');
		return true;
	});
});

test('with "continue on fail" a refusal becomes an item carrying the whole problem', async () => {
	const { output } = run({
		params: {
			resource: 'invoice',
			operation: 'create',
			invoice: INVOICE,
			syntax: 'ubl',
			profile: 'xrechnung',
			binaryPropertyName: 'data',
			options: {},
		},
		response: problem(REFUSAL),
		continueOnFail: true,
	});
	const [[item]] = await output();
	assert.equal(item.json.error, 'Invoice not permitted');
	assert.equal(item.json.status, 422);
	assert.deepEqual(item.json.findings, REFUSAL.findings);
	assert.equal(item.binary, undefined);
});
