/**
 * Shared dashboard utilities - JSON safety, XSS escaping, fetch with timeout.
 */
(function (global) {
    'use strict';

    const DEFAULT_FETCH_MS = 15000;

    function escapeHtml(value) {
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function parseJsonText(text, label) {
        const trimmed = String(text || '').replace(/^\uFEFF/, '').trim();
        if (!trimmed) throw new Error(`${label}: pusty plik`);
        let data;
        try {
            data = JSON.parse(trimmed);
        } catch (e) {
            throw new Error(`${label}: ${e.message}`);
        }
        if (data === null) throw new Error(`${label}: null`);
        return data;
    }

    async function parseJsonResponse(response, label) {
        const text = await response.text();
        return parseJsonText(text, label);
    }

    async function fetchWithTimeout(url, options, timeoutMs) {
        const ms = Number.isFinite(timeoutMs) ? timeoutMs : DEFAULT_FETCH_MS;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), ms);
        const externalSignal = options && options.signal;
        if (externalSignal) {
            if (externalSignal.aborted) controller.abort();
            else externalSignal.addEventListener('abort', () => controller.abort(), { once: true });
        }
        try {
            const res = await fetch(url, { ...options, signal: controller.signal });
            if (!res.ok) {
                const body = await res.text().catch(() => '');
                throw new Error(`HTTP ${res.status}${body ? `: ${body.slice(0, 200)}` : ''}`);
            }
            return res;
        } catch (e) {
            if (e && e.name === 'AbortError') throw new Error(`Timeout (${ms}ms): ${url}`);
            throw e;
        } finally {
            clearTimeout(timer);
        }
    }

    async function fetchJson(url, options, timeoutMs) {
        const res = await fetchWithTimeout(url, options, timeoutMs);
        return parseJsonResponse(res, url);
    }

    global.DashboardUtils = {
        escapeHtml,
        parseJsonText,
        parseJsonResponse,
        fetchWithTimeout,
        fetchJson,
        DEFAULT_FETCH_MS
    };
})(typeof window !== 'undefined' ? window : globalThis);
