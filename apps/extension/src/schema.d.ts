declare module "mapping-validator" {
  const check: {
    (data: unknown): data is import("@accessiblemcp/contracts").Mapping;
    errors?: { instancePath: string; message: string }[];
  };
  export default check;
}
