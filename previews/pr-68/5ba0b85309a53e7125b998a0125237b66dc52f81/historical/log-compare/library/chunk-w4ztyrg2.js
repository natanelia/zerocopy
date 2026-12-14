// memory.ts
var PAGE_BYTES = 65536;
var MINIMUM_BYTES = 2 * PAGE_BYTES;
var MAXIMUM_BYTES = 2147418112;
var maximumBytes = 256 * 1024 * 1024;
var NATIVE_LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
var typedArrayPrototype = Object.getPrototypeOf(Float64Array.prototype);
var typedArrayTag = Object.getOwnPropertyDescriptor(typedArrayPrototype, Symbol.toStringTag).get;
var typedArrayBuffer = Object.getOwnPropertyDescriptor(typedArrayPrototype, "buffer").get;
var typedArrayOffset = Object.getOwnPropertyDescriptor(typedArrayPrototype, "byteOffset").get;
var typedArrayLength = Object.getOwnPropertyDescriptor(typedArrayPrototype, "length").get;
function configureMemory2(options) {
  const value = options?.maximumBytes;
  if (!Number.isSafeInteger(value) || value < MINIMUM_BYTES || value > MAXIMUM_BYTES || value % PAGE_BYTES !== 0) {
    throw new RangeError("maximumBytes must be a multiple of 65536, between 131072 and 2147418112");
  }
  maximumBytes = value;
}
function memoryDescriptor(copyBytes = 0, readOnly = false) {
  const initial = Math.max(2, Math.ceil(copyBytes / PAGE_BYTES));
  const maximum = readOnly && copyBytes ? initial : maximumBytes / PAGE_BYTES;
  if (initial > maximum || initial * PAGE_BYTES > MAXIMUM_BYTES) {
    throw new RangeError("Snapshot exceeds the configured arena memory limit");
  }
  return { initial, maximum, shared: true };
}

export { NATIVE_LITTLE_ENDIAN, typedArrayTag, typedArrayBuffer, typedArrayOffset, typedArrayLength, configureMemory2, memoryDescriptor };
