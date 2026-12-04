// 兼容模式的 `require` 垫片：一份**固定、可审计**的模块清单（ADR-0006）。
//
// 为什么需要：MusicFree / LX 生态的插件是 CommonJS 模块 + npm 依赖，没有域名声明。
// 为什么只做垫片：任意模块解析 = 放弃审计；因此清单之外一律抛出**可执行的错误**
// （说明缺哪个模块、清单里有什么、该怎么移植），而不是让插件在深处因为 undefined 莫名其妙地失败。
//
// 当前清单（全部是子集，语义以本文件为唯一口径）：
//   he          —— HTML 实体解码/编码（最常用）
//   axios       —— 请求转成宿主 fetch（白名单 / 兼容模式域名策略仍然生效）
//   dayjs       —— 日期解析、格式化、加减、startOf/endOf、diff
//   crypto-js   —— MD5 / SHA256 + Hex/Base64/Utf8/Latin1 编码 + WordArray 基础（B 站 WBI 够用）
//   qs          —— querystring 的 stringify / parse（默认 indices 数组格式）
//   big-integer —— 大整数：modPow / toString(radix) / 四则（基于引擎原生 BigInt）
//
// 这个文件在 bootstrap.js **之后**执行：它用到 bootstrap 装好的 fetch / console。
(function () {
    // ================================================================ 字节工具
    // 垫片内部一律以「字节数组」为中间表示，再交给 WordArray / 宿主哈希。
    const utf8Encode = (text) => {
        const bytes = [];
        const source = String(text);
        for (let i = 0; i < source.length; i++) {
            let code = source.charCodeAt(i);
            if (code >= 0xd800 && code <= 0xdbff && i + 1 < source.length) {
                const next = source.charCodeAt(i + 1);
                if (next >= 0xdc00 && next <= 0xdfff) {
                    code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
                    i++;
                }
            }
            if (code < 0x80) {
                bytes.push(code);
            } else if (code < 0x800) {
                bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
            } else if (code < 0x10000) {
                bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
            } else {
                bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f),
                           0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
            }
        }
        return bytes;
    };

    const utf8Decode = (bytes) => {
        let out = '';
        for (let i = 0; i < bytes.length;) {
            const first = bytes[i];
            let code;
            let size;
            if (first < 0x80) { code = first; size = 1; }
            else if ((first & 0xe0) === 0xc0) { code = first & 0x1f; size = 2; }
            else if ((first & 0xf0) === 0xe0) { code = first & 0x0f; size = 3; }
            else if ((first & 0xf8) === 0xf0) { code = first & 0x07; size = 4; }
            else { code = 0xfffd; size = 1; }
            if (size > 1) {
                let valid = true;
                for (let k = 1; k < size; k++) {
                    const cont = bytes[i + k];
                    if (cont === undefined || (cont & 0xc0) !== 0x80) { valid = false; break; }
                    code = (code << 6) | (cont & 0x3f);
                }
                if (!valid) { code = 0xfffd; size = 1; }
            }
            i += size;
            if (code > 0xffff) {
                code -= 0x10000;
                out += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
            } else {
                out += String.fromCharCode(code);
            }
        }
        return out;
    };

    const hexEncode = (bytes) => {
        let out = '';
        for (let i = 0; i < bytes.length; i++) {
            out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
        }
        return out;
    };

    const hexDecode = (text) => {
        const clean = String(text).replace(/[^0-9a-fA-F]/g, '');
        const bytes = [];
        for (let i = 0; i < clean.length; i += 2) {
            bytes.push(parseInt(clean.length - i === 1 ? clean[i] + '0' : clean.slice(i, i + 2), 16));
        }
        return bytes;
    };

    const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

    const base64Encode = (bytes) => {
        let out = '';
        for (let i = 0; i < bytes.length; i += 3) {
            const b0 = bytes[i];
            const b1 = bytes[i + 1];
            const b2 = bytes[i + 2];
            out += BASE64_CHARS[b0 >> 2];
            out += BASE64_CHARS[((b0 & 0x03) << 4) | ((b1 === undefined ? 0 : b1) >> 4)];
            out += b1 === undefined ? '=' : BASE64_CHARS[((b1 & 0x0f) << 2) | ((b2 === undefined ? 0 : b2) >> 6)];
            out += b2 === undefined ? '=' : BASE64_CHARS[b2 & 0x3f];
        }
        return out;
    };

    const base64Decode = (text) => {
        const clean = String(text).replace(/[^A-Za-z0-9+/]/g, '');
        const bytes = [];
        for (let i = 0; i < clean.length; i += 4) {
            const n0 = BASE64_CHARS.indexOf(clean[i]);
            const n1 = BASE64_CHARS.indexOf(clean[i + 1]);
            const n2 = clean[i + 2] === undefined ? -1 : BASE64_CHARS.indexOf(clean[i + 2]);
            const n3 = clean[i + 3] === undefined ? -1 : BASE64_CHARS.indexOf(clean[i + 3]);
            if (n0 < 0 || n1 < 0) break;
            bytes.push(((n0 << 2) | (n1 >> 4)) & 0xff);
            if (n2 >= 0) bytes.push(((n1 << 4) | (n2 >> 2)) & 0xff);
            if (n3 >= 0) bytes.push(((n2 << 6) | n3) & 0xff);
        }
        return bytes;
    };

    // ================================================================ crypto-js 子集
    // 哈希本身在**宿主**（Rust：sha2 / md-5）里算，JS 只做编码与形状：
    // 这样密码学实现只有一份，垫片里不会出现第二份（容易写错的）MD5。
    const cryptoJs = (function () {
        const WORD_BYTES = 4;

        function wordArrayFromBytes(bytes) {
            const words = [];
            for (let i = 0; i < bytes.length; i++) {
                words[i >>> 2] = (words[i >>> 2] || 0) | (bytes[i] << (24 - (i % 4) * 8));
            }
            return new WordArray(words, bytes.length);
        }

        function WordArray(words, sigBytes) {
            this.words = words || [];
            this.sigBytes = sigBytes === undefined ? this.words.length * WORD_BYTES : sigBytes;
        }

        WordArray.prototype.toBytes = function () {
            const bytes = [];
            for (let i = 0; i < this.sigBytes; i++) {
                bytes.push((this.words[i >>> 2] >>> (24 - (i % 4) * 8)) & 0xff);
            }
            return bytes;
        };
        WordArray.prototype.toString = function (encoder) { return (encoder || Hex).stringify(this); };
        WordArray.prototype.clone = function () { return new WordArray(this.words.slice(0), this.sigBytes); };
        WordArray.prototype.clamp = function () {
            const bytes = this.toBytes();
            const clamped = wordArrayFromBytes(bytes);
            this.words = clamped.words;
            this.sigBytes = clamped.sigBytes;
            return this;
        };
        WordArray.prototype.concat = function (other) {
            const merged = wordArrayFromBytes(this.toBytes().concat(other.toBytes()));
            this.words = merged.words;
            this.sigBytes = merged.sigBytes;
            return this;
        };

        const Hex = {
            stringify: (wordArray) => hexEncode(wordArray.toBytes()),
            parse: (text) => wordArrayFromBytes(hexDecode(text)),
        };
        const Utf8 = {
            stringify: (wordArray) => utf8Decode(wordArray.toBytes()),
            parse: (text) => wordArrayFromBytes(utf8Encode(text)),
        };
        const Latin1 = {
            stringify: (wordArray) => wordArray.toBytes().map((b) => String.fromCharCode(b)).join(''),
            parse: (text) => {
                const bytes = [];
                const source = String(text);
                for (let i = 0; i < source.length; i++) bytes.push(source.charCodeAt(i) & 0xff);
                return wordArrayFromBytes(bytes);
            },
        };
        const Base64 = {
            stringify: (wordArray) => base64Encode(wordArray.toBytes()),
            parse: (text) => wordArrayFromBytes(base64Decode(text)),
        };

        // 输入可以是字符串、WordArray、字节数组（Uint8Array / number[]）
        function messageBytes(message) {
            if (message instanceof WordArray) return message.toBytes();
            if (Array.isArray(message)) return message.slice(0);
            if (typeof Uint8Array !== 'undefined' && message instanceof Uint8Array) {
                return Array.prototype.slice.call(message);
            }
            return utf8Encode(typeof message === 'string' ? message : String(message));
        }

        function digest(algo, message) {
            return Hex.parse(globalThis.__hostDigest(algo, hexEncode(messageBytes(message))));
        }

        // 子集之外的算法/模式：显式报错，避免插件拿到 undefined 后在深处炸掉
        function unsupported(name) {
            return function () {
                const message = 'crypto-js 子集不包含 ' + name
                    + '：兼容模式只内置 MD5 / SHA256 与 Hex / Base64 / Utf8 / Latin1 编码；'
                    + '需要 ' + name + ' 的插件请移植为单文件 ABI 或改用清单内的算法';
                globalThis.__gentlyLoadError = message;
                throw new Error(message);
            };
        }

        const api = {
            MD5: (message) => digest('md5', message),
            SHA256: (message) => digest('sha256', message),
            enc: { Hex: Hex, Utf8: Utf8, Latin1: Latin1, Base64: Base64 },
            lib: {
                WordArray: {
                    create(words, sigBytes) {
                        // crypto-js 的 create 收的是 words；实际插件更多直接传**字节数组**，
                        // 这里按元素范围判断（全部 <= 0xff 视为字节），两种写法都认。
                        const isBytes = Array.isArray(words) && words.length > 0
                            && words.every((n) => Number.isInteger(n) && n >= 0 && n <= 0xff);
                        return isBytes
                            ? wordArrayFromBytes(words.slice(0))
                            : new WordArray(words ? words.slice(0) : [], sigBytes);
                    },
                    random(byteCount) {
                        const bytes = [];
                        for (let i = 0; i < byteCount; i++) bytes.push(Math.floor(Math.random() * 256));
                        return wordArrayFromBytes(bytes);
                    },
                },
            },
        };

        ['AES', 'DES', 'TripleDES', 'RC4', 'Rabbit', 'SHA1', 'SHA224', 'SHA384', 'SHA512', 'SHA3',
         'HmacMD5', 'HmacSHA1', 'HmacSHA256', 'HmacSHA512', 'PBKDF2', 'EvpKDF', 'mode', 'pad',
         'format'].forEach((name) => { api[name] = unsupported(name); });

        return api;
    })();

    // ================================================================ axios 子集
    // 请求全部走宿主 fetch：兼容模式的域名策略、@hosts 白名单、SSRF 防线
    // **都在宿主里**，垫片不可能绕过。
    const axios = (function () {
        const hostFetch = globalThis.fetch;
        const METHODS = ['get', 'post', 'put', 'delete', 'patch', 'head', 'options'];
        const defaultHeaders = () => ({
            common: {}, get: {}, post: {}, put: {}, delete: {}, patch: {}, head: {}, options: {},
        });

        const isPlainObject = (value) => value !== null && typeof value === 'object'
            && !Array.isArray(value) && Object.prototype.toString.call(value) !== '[object Date]';

        function serializeParams(params) {
            if (!isPlainObject(params)) return '';
            const parts = [];
            Object.keys(params).forEach((key) => {
                const value = params[key];
                if (value === undefined || value === null) return;
                // 数组按 axios 默认序列化器写成 `key[]`（服务端按 URLSearchParams 解码后同义）；
                // 编码用 encodeURIComponent —— 与 1.x 的 `+`/裸 `[]` 只是字符层面的差异。
                const items = Array.isArray(value) ? value : [value];
                const name = Array.isArray(value) ? key + '[]' : key;
                items.forEach((item) => {
                    if (item === undefined || item === null) return;
                    const text = typeof item === 'object' ? JSON.stringify(item) : String(item);
                    parts.push(encodeURIComponent(name) + '=' + encodeURIComponent(text));
                });
            });
            return parts.join('&');
        }

        function buildUrl(config) {
            let url = String(config.url === undefined ? '' : config.url);
            const base = config.baseURL;
            if (base && !/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
                url = String(base).replace(/\/+$/, '') + (url.charAt(0) === '/' ? url : '/' + url);
            }
            const query = serializeParams(config.params);
            if (query) url += (url.indexOf('?') === -1 ? '?' : '&') + query;
            return url;
        }

        const headerValue = (headers, name) => {
            const target = String(name).toLowerCase();
            const keys = Object.keys(headers || {});
            for (let i = 0; i < keys.length; i++) {
                if (keys[i].toLowerCase() === target) return headers[keys[i]];
            }
            return undefined;
        };

        const HEADER_BUCKETS = ['common', 'get', 'post', 'put', 'patch', 'delete', 'head', 'options'];

        /** axios 允许 `axios.create({headers: {Referer: 'x'}})` 这种「扁平」写法，这里挑出来。 */
        function flatDefaults(defaultsHeaders) {
            const flat = {};
            if (!isPlainObject(defaultsHeaders)) return flat;
            Object.keys(defaultsHeaders).forEach((key) => {
                const value = defaultsHeaders[key];
                if (HEADER_BUCKETS.indexOf(key.toLowerCase()) === -1 && typeof value !== 'object') {
                    flat[key] = value;
                }
            });
            return flat;
        }

        function mergeHeaders(config, defaults) {
            const method = String(config.method || 'get').toLowerCase();
            const headers = {};
            const assign = (source) => {
                if (!isPlainObject(source)) return;
                Object.keys(source).forEach((key) => {
                    const value = source[key];
                    if (value !== undefined && value !== null) headers[key] = String(value);
                });
            };
            const defaults_ = defaults || {};
            const bucket = (name) => (isPlainObject(defaults_.headers) ? defaults_.headers[name] : undefined);
            assign(bucket('common'));
            assign(bucket(method));
            assign(flatDefaults(defaults_.headers));
            assign(config.headers);
            if (config.data !== undefined && config.data !== null && typeof config.data === 'object'
                && headerValue(headers, 'content-type') === undefined) {
                headers['Content-Type'] = 'application/json;charset=utf-8';
            }
            return headers;
        }

        function serializeBody(data, method, headers) {
            if (data === undefined || data === null || method === 'GET' || method === 'HEAD') return undefined;
            if (typeof data === 'string') return data;
            if (typeof data === 'object') {
                if (headerValue(headers, 'content-type') === undefined) {
                    headers['Content-Type'] = 'application/json;charset=utf-8';
                }
                return JSON.stringify(data);
            }
            return String(data);
        }

        function parseBody(text, headers, responseType) {
            if (responseType === 'text') return text;
            const contentType = String(headerValue(headers, 'content-type') || '');
            const looksJson = /^\s*[[{]/.test(text);
            if (responseType === 'json' || (!responseType && (contentType.indexOf('json') !== -1 || looksJson))) {
                try { return JSON.parse(text); } catch (err) { return text; }
            }
            return text;
        }

        function networkError(cause, config) {
            const error = new Error(cause && cause.message ? cause.message : String(cause));
            error.isAxiosError = true;
            error.code = 'ERR_NETWORK';
            error.config = config;
            return error;
        }

        /** 按 axios 的语义把一串拦截器挂到同一条 Promise 链上（成功/失败两条路径都保留）。 */
        function applyInterceptors(chain, handlers) {
            return handlers.reduce(
                (current, handler) => current.then(
                    (value) => (typeof handler.fulfilled === 'function' ? handler.fulfilled(value) : value),
                    (error) => (typeof handler.rejected === 'function'
                        ? handler.rejected(error)
                        : Promise.reject(error))
                ),
                chain
            );
        }

        function createInterceptorManager() {
            const handlers = [];
            let nextId = 1;
            return {
                handlers: handlers,
                use(fulfilled, rejected) {
                    const id = nextId++;
                    handlers.push({ id: id, fulfilled: fulfilled, rejected: rejected });
                    return id;
                },
                eject(id) {
                    const index = handlers.findIndex((handler) => handler.id === id);
                    if (index !== -1) handlers.splice(index, 1);
                },
                clear() { handlers.length = 0; },
            };
        }

        function send(config) {
            const method = String(config.method || 'get').toUpperCase();
            const url = buildUrl(config);
            const headers = mergeHeaders(config, config.__defaults);
            const body = serializeBody(config.data, method, headers);
            let pending;
            try {
                pending = hostFetch(url, { method: method, headers: headers, body: body });
            } catch (err) {
                // 宿主 fetch 的错误（权限 / 白名单 / 超时）必须原样带出去：
                // 错误文本里的 GENTLY_* 标记是宿主归类错误码的依据。
                return Promise.reject(networkError(err, config));
            }
            return pending.then((res) => res.text().then((text) => {
                const responseHeaders = {};
                (res.headers || []).forEach((pair) => {
                    responseHeaders[String(pair[0]).toLowerCase()] = String(pair[1]);
                });
                const response = {
                    data: parseBody(text, responseHeaders, config.responseType),
                    status: res.status,
                    statusText: '',
                    headers: responseHeaders,
                    config: config,
                };
                const validate = typeof config.validateStatus === 'function'
                    ? config.validateStatus
                    : (status) => status >= 200 && status < 300;
                if (!validate(res.status)) {
                    const error = new Error('Request failed with status code ' + res.status);
                    error.isAxiosError = true;
                    error.code = res.status >= 500 ? 'ERR_BAD_RESPONSE' : 'ERR_BAD_REQUEST';
                    error.config = config;
                    error.response = response;
                    return Promise.reject(error);
                }
                return response;
            }));
        }

        function createInstance(defaults) {
            const requestInterceptors = createInterceptorManager();
            const responseInterceptors = createInterceptorManager();

            const instance = function (config) {
                const merged = Object.assign({}, instance.defaults, config || {});
                merged.__defaults = instance.defaults;
                let chain = Promise.resolve(merged);
                // axios：请求拦截器按**注册逆序**执行，响应拦截器按注册顺序
                chain = applyInterceptors(chain, requestInterceptors.handlers.slice(0).reverse());
                chain = chain.then((prepared) => send(prepared || merged));
                chain = applyInterceptors(chain, responseInterceptors.handlers);
                return chain;
            };

            instance.defaults = defaults;
            instance.request = instance;
            METHODS.forEach((method) => {
                // get / head / delete / options 的第二个参数是 config，其余是 data
                const dataLess = method === 'get' || method === 'head'
                    || method === 'delete' || method === 'options';
                instance[method] = function (url, second, third) {
                    if (dataLess) {
                        return instance(Object.assign({}, second || {}, { method: method, url: url }));
                    }
                    return instance(Object.assign({}, third || {}, { method: method, url: url, data: second }));
                };
            });
            instance.create = (config) => {
                const merged = Object.assign({}, instance.defaults, config || {});
                // headers 要逐层合并（axios 的 create 不会整体替换 headers）
                merged.headers = Object.assign({}, instance.defaults.headers, (config || {}).headers);
                return createInstance(merged);
            };
            instance.all = (promises) => Promise.all(promises);
            instance.spread = (callback) => (values) => callback.apply(null, values);
            instance.isAxiosError = (value) => Boolean(value && value.isAxiosError);
            instance.interceptors = { request: requestInterceptors, response: responseInterceptors };
            return instance;
        }

        return createInstance({ headers: defaultHeaders(), params: {}, timeout: 0 });
    })();

    // ================================================================ dayjs 子集
    const dayjs = (function () {
        const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
                        'September', 'October', 'November', 'December'];
        const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct',
                              'Nov', 'Dec'];
        const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const DAYS_MIN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

        const UNIT_ALIAS = {
            y: 'year', year: 'year', years: 'year',
            M: 'month', month: 'month', months: 'month',
            w: 'week', week: 'week', weeks: 'week',
            d: 'day', day: 'day', days: 'day',
            h: 'hour', hour: 'hour', hours: 'hour',
            m: 'minute', minute: 'minute', minutes: 'minute',
            s: 'second', second: 'second', seconds: 'second',
            ms: 'millisecond', millisecond: 'millisecond', milliseconds: 'millisecond',
        };
        const UNIT_MS = {
            millisecond: 1, second: 1000, minute: 60000, hour: 3600000, day: 86400000, week: 604800000,
        };

        const pad = (value, width) => {
            let text = String(Math.abs(value));
            while (text.length < width) text = '0' + text;
            return (value < 0 ? '-' : '') + text;
        };
        const unitOf = (unit) => {
            const key = UNIT_ALIAS[String(unit)];
            if (!key) {
                throw new Error('dayjs 子集不支持的时间单位：' + unit
                    + '（支持 year/month/week/day/hour/minute/second/millisecond）');
            }
            return key;
        };
        const absFloor = (value) => (value < 0 ? Math.ceil(value) || 0 : Math.floor(value));

        function Dayjs(ms) { this.$ms = ms; }

        function parseInput(input) {
            if (input === undefined || input === null) return Date.now();
            if (typeof input === 'number') return input;
            if (input instanceof Dayjs) return input.$ms;
            if (input instanceof Date) return input.getTime();
            const text = String(input).trim();
            // 纯日期 / 常见「日期 时间」写法按**本地**时间解析
            // （原生 `new Date('2024-01-01')` 会当 UTC，与 dayjs 语义不同）
            let matched = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
            if (matched) {
                return new Date(Number(matched[1]), Number(matched[2]) - 1, Number(matched[3])).getTime();
            }
            matched = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(text);
            if (matched) {
                return new Date(Number(matched[1]), Number(matched[2]) - 1, Number(matched[3]),
                    Number(matched[4]), Number(matched[5]), Number(matched[6] || 0),
                    Number(matched[7] || 0)).getTime();
            }
            return new Date(text).getTime();
        }

        const GETTERS = {
            year: (date) => date.getFullYear(),
            month: (date) => date.getMonth(),
            date: (date) => date.getDate(),
            day: (date) => date.getDay(),
            hour: (date) => date.getHours(),
            minute: (date) => date.getMinutes(),
            second: (date) => date.getSeconds(),
            millisecond: (date) => date.getMilliseconds(),
        };
        const SETTERS = {
            year: (date, value) => date.setFullYear(value),
            month: (date, value) => date.setMonth(value),
            date: (date, value) => date.setDate(value),
            day: (date, value) => date.setDate(date.getDate() - date.getDay() + Number(value)),
            hour: (date, value) => date.setHours(value),
            minute: (date, value) => date.setMinutes(value),
            second: (date, value) => date.setSeconds(value),
            millisecond: (date, value) => date.setMilliseconds(value),
        };

        function shift(instance, amount, unit) {
            const key = unitOf(unit);
            if (key === 'hour' || key === 'minute' || key === 'second' || key === 'millisecond') {
                return new Dayjs(instance.$ms + Number(amount) * UNIT_MS[key]);
            }
            const date = new Date(instance.$ms);
            if (key === 'year') date.setFullYear(date.getFullYear() + Number(amount));
            else if (key === 'month') date.setMonth(date.getMonth() + Number(amount));
            else date.setDate(date.getDate() + Number(amount) * (key === 'week' ? 7 : 1));
            return new Dayjs(date.getTime());
        }

        function startOf(instance, unit) {
            const key = unitOf(unit);
            const date = new Date(instance.$ms);
            if (key === 'year') { date.setMonth(0, 1); date.setHours(0, 0, 0, 0); }
            else if (key === 'month') { date.setDate(1); date.setHours(0, 0, 0, 0); }
            else if (key === 'week') { date.setDate(date.getDate() - date.getDay()); date.setHours(0, 0, 0, 0); }
            else if (key === 'day') { date.setHours(0, 0, 0, 0); }
            else if (key === 'hour') { date.setMinutes(0, 0, 0); }
            else if (key === 'minute') { date.setSeconds(0, 0); }
            else if (key === 'second') { date.setMilliseconds(0); }
            return new Dayjs(date.getTime());
        }

        /** dayjs 同款月份差：`a - b`（按整月 + 余量比例）。 */
        function monthDiff(aMs, bMs) {
            if (new Date(aMs).getDate() < new Date(bMs).getDate()) return -monthDiff(bMs, aMs);
            const a = new Date(aMs);
            const b = new Date(bMs);
            const whole = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
            const anchor = shift(new Dayjs(aMs), whole, 'month').$ms;
            const negative = (bMs - anchor) < 0;
            const anchor2 = shift(new Dayjs(aMs), whole + (negative ? -1 : 1), 'month').$ms;
            const value = -(whole + (bMs - anchor) / (negative ? anchor - anchor2 : anchor2 - anchor));
            return value || 0;
        }

        const TOKENS = /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|dd|d|HH|H|hh|h|mm|m|ss|s|SSS|A|a|ZZ|Z|X|x/g;

        Dayjs.prototype.format = function (pattern) {
            const format = pattern === undefined ? 'YYYY-MM-DDTHH:mm:ssZ' : String(pattern);
            if (!Number.isFinite(this.$ms)) return 'Invalid Date';
            const date = new Date(this.$ms);
            const offset = -date.getTimezoneOffset();
            const sign = offset < 0 ? '-' : '+';
            const offsetHour = pad(Math.floor(Math.abs(offset) / 60), 2);
            const offsetMinute = pad(Math.abs(offset) % 60, 2);
            const hour12 = date.getHours() % 12 || 12;
            return format.replace(TOKENS, (token, literal) => {
                if (literal !== undefined) return literal;
                switch (token) {
                    case 'YYYY': return pad(date.getFullYear(), 4);
                    case 'YY': return pad(date.getFullYear() % 100, 2);
                    case 'MMMM': return MONTHS[date.getMonth()];
                    case 'MMM': return MONTHS_SHORT[date.getMonth()];
                    case 'MM': return pad(date.getMonth() + 1, 2);
                    case 'M': return String(date.getMonth() + 1);
                    case 'DD': return pad(date.getDate(), 2);
                    case 'D': return String(date.getDate());
                    case 'dddd': return DAYS[date.getDay()];
                    case 'ddd': return DAYS_SHORT[date.getDay()];
                    case 'dd': return DAYS_MIN[date.getDay()];
                    case 'd': return String(date.getDay());
                    case 'HH': return pad(date.getHours(), 2);
                    case 'H': return String(date.getHours());
                    case 'hh': return pad(hour12, 2);
                    case 'h': return String(hour12);
                    case 'mm': return pad(date.getMinutes(), 2);
                    case 'm': return String(date.getMinutes());
                    case 'ss': return pad(date.getSeconds(), 2);
                    case 's': return String(date.getSeconds());
                    case 'SSS': return pad(date.getMilliseconds(), 3);
                    case 'A': return date.getHours() < 12 ? 'AM' : 'PM';
                    case 'a': return date.getHours() < 12 ? 'am' : 'pm';
                    case 'ZZ': return sign + offsetHour + offsetMinute;
                    case 'Z': return sign + offsetHour + ':' + offsetMinute;
                    case 'X': return String(Math.floor(this.$ms / 1000));
                    case 'x': return String(this.$ms);
                    default: return token;
                }
            });
        };

        ['year', 'month', 'date', 'day', 'hour', 'minute', 'second', 'millisecond'].forEach((unit) => {
            Dayjs.prototype[unit] = function (value) {
                if (value === undefined) {
                    if (!Number.isFinite(this.$ms)) return NaN;
                    return GETTERS[unit](new Date(this.$ms));
                }
                const date = new Date(this.$ms);
                SETTERS[unit](date, value);
                return new Dayjs(date.getTime());
            };
        });

        Dayjs.prototype.add = function (amount, unit) { return shift(this, amount, unit); };
        Dayjs.prototype.subtract = function (amount, unit) { return shift(this, -Number(amount), unit); };
        Dayjs.prototype.startOf = function (unit) { return startOf(this, unit); };
        Dayjs.prototype.endOf = function (unit) {
            return new Dayjs(shift(startOf(this, unit), 1, unit).$ms - 1);
        };
        Dayjs.prototype.clone = function () { return new Dayjs(this.$ms); };
        Dayjs.prototype.valueOf = function () { return this.$ms; };
        Dayjs.prototype.unix = function () { return Math.floor(this.$ms / 1000); };
        Dayjs.prototype.toDate = function () { return new Date(this.$ms); };
        Dayjs.prototype.toISOString = function () { return new Date(this.$ms).toISOString(); };
        Dayjs.prototype.toJSON = function () {
            return Number.isFinite(this.$ms) ? new Date(this.$ms).toISOString() : null;
        };
        Dayjs.prototype.isValid = function () { return Number.isFinite(this.$ms); };
        Dayjs.prototype.diff = function (input, unit, float) {
            const other = input instanceof Dayjs ? input : dayjs(input);
            const key = unit === undefined ? 'millisecond' : unitOf(unit);
            let result;
            if (key === 'month' || key === 'year') {
                result = monthDiff(this.$ms, other.$ms);
                if (key === 'year') result /= 12;
            } else {
                result = (this.$ms - other.$ms) / UNIT_MS[key];
            }
            return float ? result : absFloor(result);
        };
        Dayjs.prototype.isBefore = function (input) {
            return this.$ms < (input instanceof Dayjs ? input.$ms : dayjs(input).$ms);
        };
        Dayjs.prototype.isAfter = function (input) {
            return this.$ms > (input instanceof Dayjs ? input.$ms : dayjs(input).$ms);
        };
        Dayjs.prototype.isSame = function (input) {
            return this.$ms === (input instanceof Dayjs ? input.$ms : dayjs(input).$ms);
        };

        function dayjs(input) { return new Dayjs(parseInput(input)); }
        dayjs.unix = (seconds) => new Dayjs(Number(seconds) * 1000);
        dayjs.isDayjs = (value) => value instanceof Dayjs;
        dayjs.locale = (name) => {
            if (name === undefined) return 'en';
            throw new Error('dayjs 子集只提供默认的英文（en）本地化，不支持切换语言');
        };
        dayjs.extend = () => {
            throw new Error('dayjs 子集不支持插件扩展（dayjs.extend / require("dayjs/plugin/*")）：'
                + '请把需要的逻辑写在插件里');
        };
        return dayjs;
    })();

    // ================================================================ he 子集
    const he = {
        decode(text) {
            const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
            return String(text).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity) => {
                if (entity.charAt(0) === '#') {
                    const code = entity.charAt(1) === 'x' || entity.charAt(1) === 'X'
                        ? parseInt(entity.slice(2), 16)
                        : parseInt(entity.slice(1), 10);
                    return Number.isFinite(code) ? String.fromCodePoint(code) : match;
                }
                return Object.prototype.hasOwnProperty.call(NAMED, entity) ? NAMED[entity] : match;
            });
        },
        encode(text) {
            const NAMED = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
            return String(text).replace(/[&<>"']/g, (char) => NAMED[char]);
        },
    };

    // ================================================================ qs 子集
    // 只做查询串（不处理 qs 的 depth / allowDots 等高级选项）：社区插件主要用它把
    // 参数对象拼成 `a=1&b=2`，以及解析少量响应。默认数组格式与 qs 一致（indices）。
    const qs = (function () {
        function encode(value) {
            return encodeURIComponent(String(value))
                .replace(/[!'()*]/g, (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase());
        }

        function stringify(obj, options) {
            if (!obj || typeof obj !== 'object') return '';
            const format = (options && options.arrayFormat) || 'indices';
            const parts = [];
            const add = (key, value) => {
                if (value === undefined) return;
                if (value === null) value = '';
                if (Array.isArray(value)) {
                    if (format === 'repeat') {
                        value.forEach((item) => add(key, item));
                        return;
                    }
                    value.forEach((item, index) => {
                        add(format === 'brackets' ? key + '[]' : key + '[' + index + ']', item);
                    });
                    return;
                }
                if (typeof value === 'object') {
                    Object.keys(value).forEach((child) => add(key + '[' + child + ']', value[child]));
                    return;
                }
                parts.push(encode(key) + '=' + encode(value));
            };
            Object.keys(obj).forEach((key) => add(key, obj[key]));
            return parts.join('&');
        }

        function decode(text) {
            return decodeURIComponent(String(text).replace(/\+/g, ' '));
        }

        function parse(text) {
            const out = {};
            const query = String(text === undefined ? '' : text).replace(/^\?/, '');
            if (!query) return out;
            query.split('&').forEach((pair) => {
                if (!pair) return;
                const index = pair.indexOf('=');
                const rawKey = index >= 0 ? pair.slice(0, index) : pair;
                const rawValue = index >= 0 ? pair.slice(index + 1) : '';
                const key = decode(rawKey);
                const value = decode(rawValue);
                const arrayMatch = /^(.*)\[(\d*)\]$/.exec(key);
                if (arrayMatch) {
                    const name = arrayMatch[1];
                    const list = out[name] instanceof Array ? out[name] : (out[name] = []);
                    if (arrayMatch[2] === '') list.push(value);
                    else list[Number(arrayMatch[2])] = value;
                    return;
                }
                out[key] = value;
            });
            return out;
        }

        return {stringify: stringify, parse: parse, encode: encode, decode: decode};
    })();

    // ================================================================ big-integer 子集
    // 基于引擎原生 BigInt 的薄包装：只覆盖插件里实际出现的写法
    // （`bigInt(hex, 16).modPow(exp, mod).toString(16)`、四则、比较、位运算）。
    // 不提供 big-integer 的 `toArray` / `toJSON` 等冷门 API——不伪装完整实现。
    const bigInteger = (function () {
        const toBigInt = (value, radix) => {
            if (typeof value === 'bigint') return value;
            if (typeof value === 'number') return BigInt(Math.trunc(value));
            const text = String(value).trim();
            const base = radix === undefined || radix === null ? 10 : Number(radix);
            if (base === 10) return BigInt(text);
            if (base === 16) return BigInt('0x' + text.replace(/^0x/i, ''));
            if (base === 2) return BigInt('0b' + text.replace(/^0b/i, ''));
            if (base === 8) return BigInt('0o' + text.replace(/^0o/i, ''));
            throw new Error('big-integer 子集只支持 2 / 8 / 10 / 16 进制');
        };

        const modPow = (base, exponent, modulus) => {
            let result = BigInt(1) % modulus;
            let factor = base % modulus;
            let power = exponent;
            while (power > BigInt(0)) {
                if (power & BigInt(1)) result = (result * factor) % modulus;
                factor = (factor * factor) % modulus;
                power >>= BigInt(1);
            }
            return result;
        };

        function wrap(big) {
            return {
                valueOf: () => big,
                toString: (radix) => big.toString(radix === undefined ? 10 : Number(radix)),
                toRadixString: (radix) => big.toString(Number(radix)),
                toJSNumber: () => Number(big),
                add: (other) => wrap(big + toBigInt(other)),
                plus: (other) => wrap(big + toBigInt(other)),
                subtract: (other) => wrap(big - toBigInt(other)),
                minus: (other) => wrap(big - toBigInt(other)),
                multiply: (other) => wrap(big * toBigInt(other)),
                times: (other) => wrap(big * toBigInt(other)),
                divide: (other) => wrap(big / toBigInt(other)),
                mod: (other) => wrap(big % toBigInt(other)),
                pow: (exponent) => wrap(big ** toBigInt(exponent)),
                modPow: (exponent, modulus) =>
                    wrap(modPow(big, toBigInt(exponent), toBigInt(modulus))),
                compare: (other) => {
                    const target = toBigInt(other);
                    return big === target ? 0 : big > target ? 1 : -1;
                },
                equals: (other) => big === toBigInt(other),
                isZero: () => big === BigInt(0),
                isNegative: () => big < BigInt(0),
                and: (other) => wrap(big & toBigInt(other)),
                or: (other) => wrap(big | toBigInt(other)),
                shiftLeft: (bits) => wrap(big << toBigInt(bits)),
                shiftRight: (bits) => wrap(big >> toBigInt(bits)),
            };
        }

        const bigInt = (value, radix) => wrap(toBigInt(value, radix));
        bigInt.zero = wrap(BigInt(0));
        bigInt.one = wrap(BigInt(1));
        return bigInt;
    })();

    // ================================================================ LX 自定义源
    //
    // LX（洛雪）自定义源不是 CommonJS 模块：它在顶层读 `globalThis.lx`，用
    // `on('request', handler)` 注册解析器，用 `send('inited', {sources})` 交出源描述。
    // 官方 API **只有 musicUrl / lyric / pic，没有 search**（ADR-0006 / G94），
    // 所以这里把它接成「解析源」：
    // - `getMediaSource` → musicUrl（按源声明选择最接近的音质）；
    // - `getLyric` → lyric（仅当源声明了该动作）；
    // - `search` 只在源**自己声明了非标准 search 动作**时才暴露（扩展源），
    //   标准 LX 源不会出现在搜索里，避免点了就报错。
    //
    // 解析结果仍走宿主 fetch（域名白名单 / SSRF 保护不变），只是把回调改成 Promise。
    const lxState = (function () {
        const EVENT_NAMES = {inited: 'inited', request: 'request', updateAlert: 'updateAlert'};
        const handlers = {};
        let inited = null;

        const toBytes = (value, encoding) => {
            const enc = String(encoding || 'utf8').toLowerCase();
            if (typeof value === 'string') {
                if (enc === 'hex') return hexDecode(value);
                if (enc === 'base64') return base64Decode(value);
                return utf8Encode(value);
            }
            if (value instanceof Uint8Array) return Array.from(value);
            if (Array.isArray(value)) return value.map((item) => Number(item) & 0xff);
            return utf8Encode(String(value));
        };
        const fromBytes = (bytes, encoding) => {
            const enc = String(encoding || 'utf8').toLowerCase();
            const list = Array.from(bytes || []);
            if (enc === 'hex') return hexEncode(list);
            if (enc === 'base64') return base64Encode(list);
            return utf8Decode(list);
        };
        const randomBytes = (size) => {
            const length = Math.max(0, Number(size) || 0);
            let out = '';
            for (let i = 0; i < length; i++) out += '0123456789abcdef'[Math.floor(Math.random() * 16)];
            return out;
        };
        const unsupported = (name) => () => {
            const message = 'LX 兼容暂不支持 ' + name
                + '（只内置 md5 / randomBytes / buffer；AES / RSA / zlib 需要原生实现）';
            globalThis.__gentlyLoadError = message;
            throw new Error(message);
        };

        const request = function (url, options, callback) {
            const opts = options && typeof options === 'object' ? options : {};
            let cancelled = false;
            const init = {
                method: String(opts.method || 'GET').toUpperCase(),
                headers: opts.headers && typeof opts.headers === 'object' ? opts.headers : {},
            };
            if (opts.body !== undefined) {
                init.body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
            } else if (opts.form && typeof opts.form === 'object') {
                const pairs = [];
                for (const key of Object.keys(opts.form)) {
                    const value = opts.form[key];
                    if (value === undefined || value === null) continue;
                    const list = Array.isArray(value) ? value : [value];
                    for (const item of list) pairs.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(item)));
                }
                init.body = pairs.join('&');
                init.headers = Object.assign({'content-type': 'application/x-www-form-urlencoded'}, init.headers);
            } else if (opts.formData !== undefined) {
                const error = new Error('LX 兼容暂不支持 formData（请改用 form 或自己拼 multipart 字符串）');
                if (typeof callback === 'function') callback(error);
                return () => {};
            }
            Promise.resolve(globalThis.fetch(url, init))
                .then((response) => response.text().then((body) => ({response, body})))
                .then(({response, body}) => {
                    if (cancelled) return;
                    if (typeof callback === 'function') {
                        callback(null, {
                            statusCode: response.status,
                            status: response.status,
                            headers: response.headers || {},
                            body,
                        });
                    }
                })
                .catch((err) => {
                    if (!cancelled && typeof callback === 'function') callback(err);
                });
            return () => {
                cancelled = true;
            };
        };

        const buffer = {
            from: (value, encoding) => {
                const bytes = toBytes(value, encoding);
                return {
                    bytes,
                    length: bytes.length,
                    toString: (enc) => fromBytes(bytes, enc),
                };
            },
            bufToString: (value, encoding) => fromBytes(value instanceof Uint8Array ? Array.from(value) : value, encoding),
            isBuffer: (value) => !!value && Array.isArray(value.bytes),
        };

        const lx = {
            version: 2,
            env: 'desktop',
            currentScriptInfo: {name: '', description: '', version: '', author: '', homepage: ''},
            EVENT_NAMES,
            on: (event, handler) => {
                if (typeof handler === 'function') handlers[String(event)] = handler;
            },
            send: (event, payload) => {
                if (String(event) === EVENT_NAMES.inited) {
                    inited = payload && typeof payload === 'object' ? payload : {sources: {}};
                    globalThis.__lx_inited = JSON.stringify(inited);
                }
            },
            request,
            utils: {
                buffer,
                crypto: {
                    md5: (text) => globalThis.__hostDigest('md5', hexEncode(utf8Encode(String(text)))),
                    randomBytes,
                    aesEncrypt: unsupported('aesEncrypt'),
                    rsaEncrypt: unsupported('rsaEncrypt'),
                },
                zlib: {
                    inflate: unsupported('zlib.inflate'),
                    deflate: unsupported('zlib.deflate'),
                },
            },
        };
        try {
            globalThis.lx = lx;
        } catch (err) {
            /* 已存在时保留第一个（同一沙箱里只应有一个源） */
        }
        return {
            get inited() {
                return inited;
            },
            get handler() {
                return handlers[EVENT_NAMES.request];
            },
        };
    })();
    globalThis.__lx = lxState;

    // ================================================================ cheerio 子集
    //
    // MusicFree 生态里大量插件用 cheerio 解析网页。完整移植不可能（parse5 + css-select 太大），
    // 这里实现「够用且可审计」的子集：
    // - HTML 片段解析（标签 / 属性 / 文本 / script/style 原样 / 实体解码）；
    // - 常见选择器：标签、`*`、`#id`、`.class`、`[attr]` / `[attr=...]` / `*= ^= $= ~= |=`、
    //   后代 / 子代组合、`,` 分组、`:first` / `:last` / `:eq(n)` / `:nth-child(n)` / `:contains()` / `:not()`；
    // - 只读方法（text/html/attr/data/prop/val/find/children/parent/first/last/eq/filter/is/map/each）
    //   与少量写操作（append/remove/empty）。
    // 超出子集的选择器会抛可执行错误，而不是静默返回空。
    const cheerio = (function () {
        const VOID = ['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'];
        const RAW = ['script', 'style', 'textarea', 'title'];
        const isTag = (node) => !!node && node.type === 'tag';
        const decode = (text) => he.decode(String(text));
        const escapeText = (text) =>
            String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const escapeAttr = (text) =>
            String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

        function parseHtml(input) {
            const root = {type: 'root', name: '#root', attribs: {}, children: [], parent: null};
            let stack = [root];
            const source = String(input === undefined || input === null ? '' : input);
            let i = 0;
            const pushText = (text, raw) => {
                if (!text) return;
                const parent = stack[stack.length - 1];
                parent.children.push({type: 'text', data: raw ? text : decode(text), parent});
            };
            while (i < source.length) {
                if (source.startsWith('<!--', i)) {
                    const end = source.indexOf('-->', i + 4);
                    i = end < 0 ? source.length : end + 3;
                    continue;
                }
                if (source.startsWith('<!', i) || source.startsWith('<?', i)) {
                    const end = source.indexOf('>', i);
                    i = end < 0 ? source.length : end + 1;
                    continue;
                }
                if (source[i] === '<' && /[a-zA-Z/]/.test(source[i + 1] || '')) {
                    let j = i + 1;
                    let closing = false;
                    if (source[j] === '/') {
                        closing = true;
                        j += 1;
                    }
                    const nameStart = j;
                    while (j < source.length && /[a-zA-Z0-9:_-]/.test(source[j])) j += 1;
                    const name = source.slice(nameStart, j).toLowerCase();
                    if (!name) {
                        pushText('<');
                        i += 1;
                        continue;
                    }
                    if (closing) {
                        const end = source.indexOf('>', j);
                        i = end < 0 ? source.length : end + 1;
                        for (let k = stack.length - 1; k > 0; k -= 1) {
                            if (stack[k].name === name) {
                                stack = stack.slice(0, k);
                                break;
                            }
                        }
                        continue;
                    }
                    const attribs = {};
                    let selfClosing = false;
                    while (j < source.length) {
                        while (j < source.length && /\s/.test(source[j])) j += 1;
                        if (source[j] === '>') {
                            j += 1;
                            break;
                        }
                        if (source[j] === '/' && source[j + 1] === '>') {
                            selfClosing = true;
                            j += 2;
                            break;
                        }
                        const attrStart = j;
                        while (j < source.length && !/[\s=>/]/.test(source[j])) j += 1;
                        const attrName = source.slice(attrStart, j).toLowerCase();
                        while (j < source.length && /\s/.test(source[j])) j += 1;
                        let value = '';
                        if (source[j] === '=') {
                            j += 1;
                            while (j < source.length && /\s/.test(source[j])) j += 1;
                            const quote = source[j];
                            if (quote === '"' || quote === "'") {
                                const end = source.indexOf(quote, j + 1);
                                value = source.slice(j + 1, end < 0 ? source.length : end);
                                j = end < 0 ? source.length : end + 1;
                            } else {
                                const valueStart = j;
                                while (j < source.length && !/[\s>]/.test(source[j])) j += 1;
                                value = source.slice(valueStart, j);
                            }
                        }
                        if (attrName) attribs[attrName] = decode(value);
                    }
                    const node = {type: 'tag', name, attribs, children: [], parent: stack[stack.length - 1]};
                    node.parent.children.push(node);
                    if (!selfClosing && VOID.indexOf(name) < 0) {
                        if (RAW.indexOf(name) >= 0) {
                            const close = source.toLowerCase().indexOf('</' + name, j);
                            const raw = source.slice(j, close < 0 ? source.length : close);
                            if (raw) node.children.push({type: 'text', data: raw, parent: node});
                            const gt = source.indexOf('>', close < 0 ? source.length : close);
                            i = gt < 0 ? source.length : gt + 1;
                            continue;
                        }
                        stack.push(node);
                    }
                    i = j;
                    continue;
                }
                const next = source.indexOf('<', i);
                const end = next < 0 ? source.length : next;
                pushText(source.slice(i, end));
                i = end;
            }
            return root;
        }

        function serializeChildren(node) {
            if (!node || !node.children) return '';
            return node.children.map(serializeNode).join('');
        }

        function serializeNode(node) {
            if (!node) return '';
            if (node.type === 'text') return escapeText(node.data);
            if (!isTag(node)) return '';
            const attrs = Object.keys(node.attribs || {})
                .map((key) => ' ' + key + '="' + escapeAttr(node.attribs[key]) + '"')
                .join('');
            if (VOID.indexOf(node.name) >= 0) return '<' + node.name + attrs + '/>';
            return '<' + node.name + attrs + '>' + serializeChildren(node) + '</' + node.name + '>';
        }

        function textOf(node) {
            if (!node) return '';
            if (node.type === 'text') return node.data;
            if (!node.children) return '';
            return node.children.map(textOf).join('');
        }

        function walk(node, visit) {
            if (!node || !node.children) return;
            for (const child of node.children) {
                visit(child);
                walk(child, visit);
            }
        }

        function hasClass(node, name) {
            return (' ' + (node.attribs.class || '') + ' ').indexOf(' ' + name + ' ') >= 0;
        }

        function splitTop(text, separator) {
            const out = [];
            let depth = 0;
            let current = '';
            for (const char of String(text)) {
                if (char === '[' || char === '(') depth += 1;
                if (char === ']' || char === ')') depth = Math.max(0, depth - 1);
                if (char === separator && depth === 0) {
                    out.push(current);
                    current = '';
                } else {
                    current += char;
                }
            }
            out.push(current);
            return out;
        }

        function parseCompound(token) {
            const compound = {tag: '', id: '', classes: [], attrs: [], pseudos: []};
            const colon = token.indexOf(':');
            const base = colon < 0 ? token : token.slice(0, colon);
            const pseudoText = colon < 0 ? '' : token.slice(colon);
            const head = /^([a-zA-Z][a-zA-Z0-9:_-]*|\*)?/.exec(base);
            if (head && head[1]) compound.tag = head[1].toLowerCase();
            let rest = base.slice(head && head[1] ? head[1].length : 0);
            while (rest.length) {
                if (rest[0] === '#') {
                    const match = /^#([^.#\[]+)/.exec(rest);
                    if (!match) break;
                    compound.id = match[1];
                    rest = rest.slice(match[0].length);
                } else if (rest[0] === '.') {
                    const match = /^\.([^.#\[]+)/.exec(rest);
                    if (!match) break;
                    compound.classes.push(match[1]);
                    rest = rest.slice(match[0].length);
                } else if (rest[0] === '[') {
                    const end = rest.indexOf(']');
                    if (end < 0) throw new Error('cheerio 子集：属性选择器没有闭合: ' + token);
                    const body = rest.slice(1, end).trim();
                    const attrMatch = /^([^\s=~|^$*]+)\s*(?:([~|^$*]?=)\s*(.*))?$/.exec(body);
                    if (!attrMatch) throw new Error('cheerio 子集：不支持的属性选择器 [' + body + ']');
                    let value = attrMatch[3];
                    if (value !== undefined) {
                        value = value.trim().replace(/^["']|["']$/g, '');
                    }
                    compound.attrs.push({name: attrMatch[1].toLowerCase(), op: attrMatch[2] || '', value});
                    rest = rest.slice(end + 1);
                } else {
                    break;
                }
            }
            if (pseudoText) {
                for (const pseudo of pseudoText.slice(1).split(':')) {
                    if (!pseudo) continue;
                    const match = /^([a-zA-Z-]+)(?:\((.*)\))?$/.exec(pseudo);
                    if (!match) throw new Error('cheerio 子集：不支持的选择器 ' + token);
                    let argument = match[2];
                    if (argument !== undefined) argument = argument.trim().replace(/^["']|["']$/g, '');
                    compound.pseudos.push({name: match[1].toLowerCase(), argument});
                }
            }
            return compound;
        }

        function parseSelector(selector) {
            const groups = [];
            for (const groupText of splitTop(selector, ',')) {
                let text = groupText.trim();
                if (!text) continue;
                text = text.replace(/\s*>\s*/g, ' \u0000 ');
                const tokens = text.split(/\s+/).filter(Boolean);
                const parts = [];
                let pending = ' ';
                for (const token of tokens) {
                    if (token === '\u0000') {
                        pending = '>';
                        continue;
                    }
                    parts.push({compound: parseCompound(token), combinator: parts.length === 0 ? null : pending});
                    pending = ' ';
                }
                if (parts.length) groups.push(parts);
            }
            return groups;
        }

        function matchAttr(node, attr) {
            const value = node.attribs[attr.name];
            if (value === undefined) return false;
            if (!attr.op) return true;
            const actual = String(value);
            const expected = attr.value === undefined ? '' : attr.value;
            switch (attr.op) {
                case '=':
                    return actual === expected;
                case '*=':
                    return actual.indexOf(expected) >= 0;
                case '^=':
                    return actual.indexOf(expected) === 0;
                case '$=':
                    return expected.length <= actual.length && actual.slice(actual.length - expected.length) === expected;
                case '~=':
                    return (' ' + actual + ' ').indexOf(' ' + expected + ' ') >= 0;
                case '|=':
                    return actual === expected || actual.indexOf(expected + '-') === 0;
                default:
                    return false;
            }
        }

        function nthChild(node, argument) {
            if (!node.parent || !node.parent.children) return false;
            const siblings = node.parent.children.filter(isTag);
            const index = siblings.indexOf(node) + 1;
            if (argument === 'odd') return index % 2 === 1;
            if (argument === 'even') return index % 2 === 0;
            const value = parseInt(argument, 10);
            return Number.isFinite(value) && index === value;
        }

        function matches(node, compound, applySetPseudos) {
            if (!isTag(node)) return false;
            if (compound.tag && compound.tag !== '*' && node.name !== compound.tag) return false;
            if (compound.id && node.attribs.id !== compound.id) return false;
            for (const cls of compound.classes) {
                if (!hasClass(node, cls)) return false;
            }
            for (const attr of compound.attrs) {
                if (!matchAttr(node, attr)) return false;
            }
            for (const pseudo of compound.pseudos) {
                switch (pseudo.name) {
                    case 'first':
                    case 'last':
                    case 'eq':
                        if (!applySetPseudos) return true;
                        break;
                    case 'nth-child':
                        if (!nthChild(node, pseudo.argument)) return false;
                        break;
                    case 'contains':
                        if (textOf(node).indexOf(pseudo.argument || '') < 0) return false;
                        break;
                    case 'not': {
                        const inner = parseCompound(pseudo.argument || '*');
                        if (matches(node, inner, false)) return false;
                        break;
                    }
                    default:
                        throw new Error('cheerio 子集：不支持的伪类 :' + pseudo.name);
                }
            }
            return true;
        }

        function matchChain(node, parts, index) {
            if (!matches(node, parts[index].compound, false)) return false;
            if (index === 0) return true;
            const combinator = parts[index].combinator;
            if (combinator === '>') {
                return isTag(node.parent) && matchChain(node.parent, parts, index - 1);
            }
            let parent = node.parent;
            while (isTag(parent)) {
                if (matchChain(parent, parts, index - 1)) return true;
                parent = parent.parent;
            }
            return false;
        }

        function applySetPseudos(nodes, compound) {
            let out = nodes;
            for (const pseudo of compound.pseudos) {
                if (pseudo.name === 'first') out = out.slice(0, 1);
                else if (pseudo.name === 'last') out = out.slice(-1);
                else if (pseudo.name === 'eq') {
                    const index = parseInt(pseudo.argument, 10) || 0;
                    out = out[index] ? [out[index]] : [];
                }
            }
            return out;
        }

        function selectAll(root, selector) {
            const groups = parseSelector(selector);
            const all = [];
            walk(root, (node) => {
                if (isTag(node)) all.push(node);
            });
            const out = [];
            for (const parts of groups) {
                const last = parts[parts.length - 1];
                let matched = all.filter((node) => matchChain(node, parts, parts.length - 1));
                matched = applySetPseudos(matched, last.compound);
                for (const node of matched) {
                    if (out.indexOf(node) < 0) out.push(node);
                }
            }
            return out;
        }

        function unique(nodes) {
            const out = [];
            for (const node of nodes) if (out.indexOf(node) < 0) out.push(node);
            return out;
        }

        function createQuery(root) {
            const q = function (input) {
                let nodes = [];
                if (input === undefined || input === null) {
                    nodes = [root];
                } else if (typeof input === 'string') {
                    if (/^\s*</.test(input)) {
                        const fragment = parseHtml(input);
                        nodes = fragment.children.filter(isTag);
                    } else {
                        nodes = selectAll(root, input);
                    }
                } else if (Array.isArray(input)) {
                    nodes = input.filter(Boolean);
                } else if (typeof input === 'object') {
                    nodes = [input];
                }
                return makeSelection(nodes, root, q);
            };
            q.root = () => makeSelection([root], root, q);
            q.load = (html) => createQuery(parseHtml(html));
            q.html = (selector) => {
                if (selector === undefined) return serializeChildren(root);
                const nodes = selectAll(root, selector);
                return nodes.length ? serializeChildren(nodes[0]) : null;
            };
            q.text = (selector) => {
                if (selector === undefined) return textOf(root);
                const nodes = selectAll(root, selector);
                return nodes.length ? textOf(nodes[0]) : '';
            };
            return q;
        }

        function makeSelection(nodes, root, q) {
            const selection = unique(nodes);
            /* 注意：selection 是数组，下面会挂同名方法（filter/map/slice 是 cheerio API）。
               内部再用 selection.slice(...) 会调回自己 → 无限递归（实测栈溢出）。
               所有内部数组操作必须走 Array.prototype。 */
            const arraySlice = (list, start, end) => Array.prototype.slice.call(list, start, end);
            const arrayFilter = (list, fn) => Array.prototype.filter.call(list, fn);
            const arrayMap = (list, fn) => Array.prototype.map.call(list, fn);
            const api = {
                root,
                each(fn) {
                    selection.forEach((node, index) => fn.call(node, index, node));
                    return api;
                },
                map(fn) {
                    const mapped = [];
                    selection.forEach((node, index) => {
                        const value = fn.call(node, index, node);
                        if (Array.isArray(value)) mapped.push(...value);
                        else if (value !== undefined && value !== null) mapped.push(value);
                    });
                    return makeSelection(mapped, root, q);
                },
                get(index) {
                    if (index === undefined) return arraySlice(selection);
                    return selection[index];
                },
                toArray() {
                    return arraySlice(selection);
                },
                first() {
                    return makeSelection(arraySlice(selection, 0, 1), root, q);
                },
                last() {
                    return makeSelection(arraySlice(selection, -1), root, q);
                },
                eq(index) {
                    const i = Number(index);
                    return makeSelection(arraySlice(selection, i, i + 1), root, q);
                },
                slice(start, end) {
                    return makeSelection(arraySlice(selection, start, end), root, q);
                },
                filter(selector) {
                    const test = typeof selector === 'function'
                        ? selector
                        : (() => {
                            const parts = parseSelector(selector);
                            return (node) => parts.some((group) => matches(node, group[group.length - 1].compound, false));
                        })();
                    return makeSelection(arrayFilter(selection, (node, index) => test.call(node, index, node)), root, q);
                },
                find(selector) {
                    const found = [];
                    for (const node of selection) {
                        for (const child of selectAll(node, selector)) found.push(child);
                    }
                    return makeSelection(found, root, q);
                },
                children(selector) {
                    const found = [];
                    for (const node of selection) {
                        if (!node.children) continue;
                        for (const child of node.children) if (isTag(child)) found.push(child);
                    }
                    return makeSelection(selector ? arrayFilter(found, (node) => selectAll(root, selector).indexOf(node) >= 0) : found, root, q);
                },
                parent(selector) {
                    const found = unique(selection.map((node) => node.parent).filter(isTag));
                    return makeSelection(selector ? arrayFilter(found, (node) => selectAll(root, selector).indexOf(node) >= 0) : found, root, q);
                },
                parents(selector) {
                    const found = [];
                    for (const node of selection) {
                        let parent = node.parent;
                        while (isTag(parent)) {
                            found.push(parent);
                            parent = parent.parent;
                        }
                    }
                    const uniqueParents = unique(found);
                    return makeSelection(selector ? arrayFilter(uniqueParents, (node) => selectAll(root, selector).indexOf(node) >= 0) : uniqueParents, root, q);
                },
                closest(selector) {
                    const found = [];
                    for (const node of selection) {
                        let current = node;
                        while (current && isTag(current)) {
                            if (selectAll(root, selector).indexOf(current) >= 0) {
                                found.push(current);
                                break;
                            }
                            current = current.parent;
                        }
                    }
                    return makeSelection(unique(found), root, q);
                },
                siblings(selector) {
                    const found = [];
                    for (const node of selection) {
                        if (!node.parent) continue;
                        for (const sibling of node.parent.children) {
                            if (sibling !== node && isTag(sibling)) found.push(sibling);
                        }
                    }
                    return makeSelection(selector ? arrayFilter(found, (node) => selectAll(root, selector).indexOf(node) >= 0) : found, root, q);
                },
                next(selector) {
                    const found = [];
                    for (const node of selection) {
                        const siblings = node.parent ? node.parent.children.filter(isTag) : [];
                        const next = siblings[siblings.indexOf(node) + 1];
                        if (next) found.push(next);
                    }
                    return makeSelection(selector ? arrayFilter(found, (node) => selectAll(root, selector).indexOf(node) >= 0) : found, root, q);
                },
                prev(selector) {
                    const found = [];
                    for (const node of selection) {
                        const siblings = node.parent ? node.parent.children.filter(isTag) : [];
                        const prev = siblings[siblings.indexOf(node) - 1];
                        if (prev) found.push(prev);
                    }
                    return makeSelection(selector ? arrayFilter(found, (node) => selectAll(root, selector).indexOf(node) >= 0) : found, root, q);
                },
                attr(name, value) {
                    if (value === undefined) return selection.length ? selection[0].attribs[name] : undefined;
                    for (const node of selection) node.attribs[name] = String(value);
                    return api;
                },
                prop(name, value) {
                    if (name === 'outerHTML') return selection.map(serializeNode).join('');
                    if (name === 'innerHTML') return selection.length ? serializeChildren(selection[0]) : '';
                    if (name === 'tagName') return selection.length ? selection[0].name : undefined;
                    return api.attr(name, value);
                },
                data(name, value) {
                    const key = 'data-' + String(name).replace(/[A-Z]/g, (char) => '-' + char.toLowerCase());
                    return api.attr(key, value);
                },
                val(value) {
                    if (value === undefined) return selection.length ? selection[0].attribs.value : undefined;
                    for (const node of selection) node.attribs.value = String(value);
                    return api;
                },
                text() {
                    return arrayMap(selection, (node) => textOf(node)).join('');
                },
                html(value) {
                    if (value === undefined) return selection.length ? serializeChildren(selection[0]) : null;
                    for (const node of selection) {
                        node.children = [];
                        const fragment = parseHtml(String(value));
                        for (const child of fragment.children) {
                            child.parent = node;
                            node.children.push(child);
                        }
                    }
                    return api;
                },
                toString() {
                    return selection.map(serializeNode).join('');
                },
                hasClass(name) {
                    return selection.some((node) => hasClass(node, name));
                },
                is(selector) {
                    const parts = parseSelector(selector);
                    return selection.some((node) => parts.some((group) => matches(node, group[group.length - 1].compound, false)));
                },
                remove() {
                    for (const node of selection) {
                        if (!node.parent || !node.parent.children) continue;
                        const index = node.parent.children.indexOf(node);
                        if (index >= 0) node.parent.children.splice(index, 1);
                    }
                    return api;
                },
                empty() {
                    for (const node of selection) node.children = [];
                    return api;
                },
                append(content) {
                    for (const node of selection) {
                        const fragment = typeof content === 'string' ? parseHtml(content) : null;
                        const children = fragment ? fragment.children : (content && content.length !== undefined ? content : [content]);
                        for (const child of children) {
                            if (!child) continue;
                            child.parent = node;
                            node.children.push(child);
                        }
                    }
                    return api;
                },
                clone() {
                    const cloneNode = (node) => {
                        if (node.type === 'text') return {type: 'text', data: node.data, parent: null};
                        const copy = {type: 'tag', name: node.name, attribs: Object.assign({}, node.attribs), children: [], parent: null};
                        copy.children = node.children.map(cloneNode);
                        for (const child of copy.children) child.parent = copy;
                        return copy;
                    };
                    return makeSelection(selection.map(cloneNode), root, q);
                },
            };
            Object.assign(selection, api);
            return selection;
        }

        const $ = createQuery({type: 'root', name: '#root', attribs: {}, children: [], parent: null});
        $.load = (html) => createQuery(parseHtml(html));
        return $;
    })();

    // ================================================================ require
    const modules = {
        'he': () => he,
        'axios': () => axios,
        'dayjs': () => dayjs,
        'crypto-js': () => cryptoJs,
        'qs': () => qs,
        'big-integer': () => bigInteger,
        'cheerio': () => cheerio,
    };
    const moduleNames = Object.keys(modules);
    const cache = {};

    function unavailable(name) {
        return '模块 ' + name + ' 不可用：兼容模式只内置固定清单 [' + moduleNames.join(', ')
            + ']（都是子集，语义见文档）。请改用清单内的模块，'
            + '或把插件移植为单文件 ABI（顶层函数 + 文件头 @hosts 注释）';
    }

    globalThis.require = function (name) {
        const key = String(name);
        if (Object.prototype.hasOwnProperty.call(cache, key)) return cache[key];
        if (!Object.prototype.hasOwnProperty.call(modules, key)) {
            // 关键：把可执行的说明放进槽位。QuickJS 的异常文本穿不过 rquickjs 的 Display，
            // 只抛 Error 的话宿主只能看到 "Exception generated by QuickJS"，用户无从下手。
            globalThis.__gentlyLoadError = unavailable(key);
            throw new Error('GENTLY_MODULE_UNAVAILABLE: ' + key);
        }
        const value = modules[key]();
        // 转译后的插件普遍写 `require('axios').default.get(...)`（TypeScript 的
        // `esModuleInterop` 产物）。MusicFree 的做法是 `pkg.default = pkg` 再把包本身返回，
        // 这里照抄：否则 `.default` 是 undefined，报错会是「cannot read property 'get' of undefined」，
        // 与真实原因（少了个 self-reference）完全看不出关系。
        // 注意 `axios` 垫片本身是**可调用对象**，所以这里对象与函数都要处理。
        const assignable = value && (typeof value === 'object' || typeof value === 'function');
        if (assignable && !Object.prototype.hasOwnProperty.call(value, 'default')) {
            try {
                value.default = value;
            } catch (err) {
                /* 冻结对象之类：不影响 require 本身 */
            }
        }
        cache[key] = value;
        return value;
    };
    // 与 MusicFree 一致：require 也挂在 __musicfree_require 上（有的插件会用第二个参数）
    globalThis.__musicfree_require = globalThis.require;
})();
