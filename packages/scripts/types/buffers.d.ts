// The upstream declarations describe a single {hash, ...} instead of an
// array of named streams. Both compiler paths include these overloads.
declare namespace buffer {
  interface StreamDeclaration {
    name: hash | string
    type: number
    count: number
  }
  function create(this: void, count: number, streams: StreamDeclaration[]): unknown
  /** Fixed-size native stream. Only indexed reads and writes are supported. */
  function get_stream(this: void, data: unknown, name: hash | string): number[]
}
declare namespace resource {
  // depth and flags are optional for ordinary two-dimensional textures.
  function create_texture(this: void, path: string, params: {
    type: number; width: number; height: number; format: number
    depth?: number; flags?: number; max_mipmaps?: number; compression_type?: number
  }, data?: unknown): hash
}
