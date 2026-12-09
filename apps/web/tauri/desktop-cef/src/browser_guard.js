// Runs in every browser tab after Tauri's own scripts and before the page's.
//
// Tauri gives every webview its IPC scripts, browser tabs included. Their
// invoke key is the only thing that lets a call through, and it leaves those
// scripts in two places a page could reach: `headers.set(...)` on a Headers
// object, and the `fetch` that sends it to the IPC protocol. This keeps both
// out of the page's hands: Headers stays native, and a request to the IPC
// protocol never leaves and never settles (a failed one would make Tauri retry
// through `postMessage`, which serializes the key with globals a page can
// replace).
//
// A page can still replace `fetch` for its own requests (analytics wrappers
// do): it reads and writes a layer over its own function, and every layer
// refuses IPC requests first.
(() => {
  const IPC_HOST = 'ipc.localhost';
  const IPC_SCHEME = 'ipc:';
  const KEY_HEADER = 'tauri-invoke-key';
  const NativeHeaders = window.Headers;
  const nativeHas = NativeHeaders.prototype.has;
  const nativeFetch = window.fetch;
  // Everything the check calls is captured now: a page can replace globals
  // and prototypes later, and none of its code may see a request in flight.
  const apply = Reflect.apply;
  const weakGet = WeakMap.prototype.get;
  const weakSet = WeakMap.prototype.set;
  const getter = (Type, name) =>
    Object.getOwnPropertyDescriptor(Type.prototype, name).get;
  const NativeURL = window.URL;
  const urlProtocol = getter(URL, 'protocol');
  const urlHostname = getter(URL, 'hostname');
  const requestUrl = getter(Request, 'url');
  const never = () => new Promise(() => {});

  const lock = (target, name, value) =>
    Object.defineProperty(target, name, {
      value,
      writable: false,
      configurable: false,
      enumerable: false,
    });
  lock(window, 'Headers', NativeHeaders);
  for (const method of ['set', 'append', 'get', 'has', 'forEach', 'entries']) {
    lock(NativeHeaders.prototype, method, NativeHeaders.prototype[method]);
  }

  const toIpc = (input) => {
    let url;
    try {
      url = apply(requestUrl, input, []);
    } catch {
      if (typeof input !== 'string') return false;
      url = input;
    }
    try {
      const parsed = new NativeURL(url, document.baseURI);
      return (
        apply(urlProtocol, parsed, []) === IPC_SCHEME ||
        apply(urlHostname, parsed, []) === IPC_HOST
      );
    } catch {
      return false;
    }
  };
  const carriesKey = (init) => {
    try {
      return apply(nativeHas, init.headers, [KEY_HEADER]);
    } catch {
      return false;
    }
  };
  const isIpc = (input, init) => toIpc(input) || carriesKey(init);

  const layers = new WeakMap();
  const over = (inner) => {
    const known = apply(weakGet, layers, [inner]);
    if (known) return known;
    // Rest parameters build their array without the page's iterator.
    const layer = function fetch(...args) {
      if (isIpc(args[0], args[1])) return never();
      return apply(inner, this, args);
    };
    apply(weakSet, layers, [inner, layer]);
    return layer;
  };

  let current = nativeFetch;
  Object.defineProperty(window, 'fetch', {
    configurable: false,
    enumerable: true,
    get: () => over(current),
    set: (value) => {
      if (typeof value === 'function') current = value;
    },
  });
})();
