export type Service = {
	name: string;
	dev: string;
	prod: string;
	local: string;
	output: string;
	orvalKey: string;
};

export const services: Service[] = [
	{
		name: "cloud-storage",
		dev: "https://dev-gateway.quewd.com/dss/api-doc/openapi.json",
		prod: "https://gateway.quewd.com/dss/api-doc/openapi.json",
		local: "http://localhost:8086/api-doc/openapi.json",
		output: "../src/lib/service-clients/service-storage/",
		orvalKey: "storageService",
	},
	{
		name: "properties-service",
		dev: "https://dev-gateway.quewd.com/dss/properties/api-doc/openapi.json",
		prod: "https://gateway.quewd.com/dss/properties/api-doc/openapi.json",
		local: "http://localhost:8086/properties/api-doc/openapi.json",
		output: "../src/lib/service-clients/service-properties/",
		orvalKey: "propertiesService",
	},
	{
		name: "document-cognition",
		dev: "https://dev-gateway.quewd.com/cognition/api-doc/openapi.json",
		prod: "https://gateway.quewd.com/cognition/api-doc/openapi.json",
		local: "http://localhost:8101/cognition/api-doc/openapi.json",
		output: "../src/lib/service-clients/service-cognition/",
		orvalKey: "cognitionService",
	},
	{
		name: "auth-service",
		dev: "https://dev-gateway.quewd.com/auth/api-doc/openapi.json",
		prod: "https://gateway.quewd.com/auth/api-doc/openapi.json",
		local: "http://localhost:8080/api-doc/openapi.json",
		output: "../src/lib/service-clients/service-auth/",
		orvalKey: "authService",
	},
	{
		name: "notification-service",
		dev: "https://dev-gateway.quewd.com/notification/api-doc/openapi.json",
		prod: "https://gateway.quewd.com/notification/api-doc/openapi.json",
		local: "http://localhost:8089/api-doc/openapi.json",
		output: "../src/lib/service-clients/service-notification/",
		orvalKey: "notificationService",
	},
	{
		name: "static-files",
		dev: "https://static-file-service-dev.quewd.com/api/api-doc/openapi.json",
		prod: "https://static-file-service.quewd.com/api/api-doc/openapi.json",
		local: "http://localhost:8094/api/api-doc/openapi.json",
		output: "../src/lib/service-clients/service-static-files/",
		orvalKey: "staticFileService",
	},
	{
		name: "connection-gateway",
		dev: "https://dev-gateway.quewd.com/connection-gateway/api-doc/openapi.json",
		prod: "https://gateway.quewd.com/connection-gateway/api-doc/openapi.json",
		local: "http://localhost:8082/api-doc/openapi.json",
		output: "../src/lib/service-clients/service-connection/",
		orvalKey: "connectionGateway",
	},
	{
		name: "contacts-service",
		dev: "https://dev-gateway.quewd.com/contacts/api-doc/openapi.json",
		prod: "https://gateway.quewd.com/contacts/api-doc/openapi.json",
		local: "http://localhost:8083/api-doc/openapi.json",
		output: "../src/lib/service-clients/service-contacts/",
		orvalKey: "contactService",
	},
	{
		name: "agent-harness",
		dev: "https://dev-gateway.quewd.com/agent-harness/api-doc/openapi.json",
		prod: "https://gateway.quewd.com/agent-harness/api-doc/openapi.json",
		local: "http://localhost:8101/api-doc/openapi.json",
		output: "../src/lib/service-clients/service-agent-harness/",
		orvalKey: "agentHarnessService",
	},
	{
		name: "unfurl-service",
		dev: "https://dev-gateway.quewd.com/unfurl/api-doc/openapi.json",
		prod: "https://gateway.quewd.com/unfurl/api-doc/openapi.json",
		local: "http://localhost:8095/api-doc/openapi.json",
		output: "../src/lib/service-clients/service-unfurl/",
		orvalKey: "unfurlService",
	},
	{
		name: "calendar-service",
		dev: "https://dev-gateway.quewd.com/calendar/api-doc/openapi.json",
		prod: "https://gateway.quewd.com/calendar/api-doc/openapi.json",
		local: "http://localhost:8088/api-doc/openapi.json",
		output: "../src/lib/service-clients/service-calendar/",
		orvalKey: "calendarService",
	},
	{
		name: "email-service",
		dev: "https://dev-gateway.quewd.com/email/api-doc/openapi.json",
		prod: "https://gateway.quewd.com/email/api-doc/openapi.json",
		local: "http://localhost:8087/api-doc/openapi.json",
		output: "../src/lib/service-clients/service-email/",
		orvalKey: "emailService",
	},
	{
		name: "search-service",
		dev: "https://search-service-dev.quewd.com/api-doc/openapi.json",
		prod: "https://search-service.quewd.com/api-doc/openapi.json",
		local: "http://localhost:8093/api-doc/openapi.json",
		output: "../src/lib/service-clients/service-search/",
		orvalKey: "searchService",
	},
	{
		name: "scheduled-action",
		dev: "https://dev-gateway.quewd.com/scheduled-action/api-doc/openapi.json",
		prod: "https://gateway.quewd.com/scheduled-action/api-doc/openapi.json",
		local: "http://localhost:8099/api-doc/openapi.json",
		output: "../src/lib/service-clients/service-scheduled-action/",
		orvalKey: "scheduledActionService",
	},
];

export const documentCognitionBase: Service = {
	name: "document-cognition",
	dev: "https://dev-gateway.quewd.com/cognition",
	prod: "https://gateway.quewd.com/cognition",
	local: "http://localhost:8101/cognition",
	output: "../src/lib/service-clients/service-cognition/",
	orvalKey: "cognitionService",
};

export function serviceUrl(service: Service): string {
	const isProd = process.env.MODE === "production";
	const isLocal =
		process.env.MODE === "local" || process.env.LOCAL_BACKEND === "true";
	const schemaUrl = isLocal
		? service.local
		: isProd
			? service.prod
			: service.dev;
	console.log(`resolved schema: ${schemaUrl}`);
	return schemaUrl;
}
