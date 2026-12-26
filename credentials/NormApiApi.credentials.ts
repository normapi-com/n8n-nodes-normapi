import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

/** An API key from the NormAPI dashboard (normapi.com/konto), sent as a Bearer token. */
export class NormApiApi implements ICredentialType {
	name = 'normApiApi';

	displayName = 'NormAPI API';

	icon: Icon = {
		light: 'file:../nodes/NormApi/normapi.svg',
		dark: 'file:../nodes/NormApi/normapi.dark.svg',
	};

	documentationUrl = 'https://github.com/normapi-com/n8n-nodes-normapi#readme';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'Create one in the NormAPI dashboard under API keys. The free plan includes 50 created invoices a month; checking and reading invoices is not counted.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://api.normapi.de',
			description: 'Change only to test against your own NormAPI server',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	// GET /v1/customers needs a key and answers 401 for an unknown or revoked one.
	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/v1/customers',
			method: 'GET',
			qs: { limit: 1 },
		},
	};
}
