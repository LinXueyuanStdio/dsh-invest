# Third-party notices

## OpenTelemetry

This package depends on the **OpenTelemetry** JavaScript SDK and OTLP/HTTP
protobuf exporter (`@opentelemetry/api`, `@opentelemetry/sdk-trace-node`,
`@opentelemetry/resources`, `@opentelemetry/exporter-trace-otlp-proto`),
© OpenTelemetry Authors, distributed under the Apache License 2.0.
They are loaded lazily and only when a trace endpoint is configured.
