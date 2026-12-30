The embedded FM-1 interpreter was built from [fm1-emu](https://github.com/joakimeriksson/fm1-emu/tree/80943d68cb508865701e057a755be468e51d8837), MIT. To rebuild with Rust in a checkout of that revision, use

```sh
rustup target add wasm32-unknown-unknown
CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1 RUSTFLAGS="--remap-path-prefix=$HOME=/build -Cllvm-args=-inline-threshold=2000 -Clink-arg=--export-table -Clink-arg=--growable-table" cargo build --locked --release -p fm1-web --target wasm32-unknown-unknown
```

Copy target/wasm32-unknown-unknown/release/fm1_web.wasm here. The interpreter only runs in a dedicated worker with no Deck IPC. Deck stores stable sector changes by exact package hash. The file codec in ui/memory.js is adapted from web/persistence.js at the same revision.
