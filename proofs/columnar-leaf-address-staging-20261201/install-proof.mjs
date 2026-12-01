// Only modify the ephemeral runner checkout, never production paths in the branch.
import {appendFileSync,readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const kernel="\n// Proof-only: input is sorted, distinct, aligned tree leaf starts.\n// Replace each consumed input slot with its newly allocated leaf address.\n// Parent groups are delimited before recursion mutates their entries.\nunsafe fn vec_clone_leaves(root: u32, depth: u32, input: u32, first: u32, end: u32) -> u32 {\n    let bytes = if depth != 0 { 128 } else { 256 };\n    let p = alloc(bytes);\n    copy_bytes(p, root, bytes);\n    if depth == 0 {\n        store_u32(input + first * 4, p);\n    } else {\n        let shift = depth * 5;\n        let mut start = first;\n        while start < end {\n            let slot = load_u32(input + start * 4).wrapping_shr(shift) & 31;\n            let mut stop = start + 1;\n            while stop < end && (load_u32(input + stop * 4).wrapping_shr(shift) & 31) == slot {\n                stop += 1;\n            }\n            let child = load_u32(root + slot * 4);\n            store_u32(p + slot * 4, vec_clone_leaves(child, depth - 1, input, start, stop));\n            start = stop;\n        }\n    }\n    p\n}\n\n#[no_mangle]\npub unsafe extern \"C\" fn proofVecCloneLeaves(root: u32, depth: u32, input: u32, count: u32) -> u32 {\n    if count == 0 { root } else { vec_clone_leaves(root, depth, input, 0, count) }\n}\n";
const p='rust/src/collections.rs';
assert(!readFileSync(p,'utf8').includes('proofVecCloneLeaves'));
appendFileSync(p,kernel);
const abiPath='rust/wasm-abi.json';
const abi=JSON.parse(readFileSync(abiPath,'utf8'));
assert(!abi['persistent-core'].proofVecCloneLeaves);
abi['persistent-core'].proofVecCloneLeaves={params:['i32','i32','i32','i32'],results:['i32']};
writeFileSync(abiPath,JSON.stringify(abi,null,2)+'\n');
appendFileSync('shared.ts','\nexport { Arena, arenaOf } from "./arena";\n');
