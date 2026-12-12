/**
 * 注入到预览 iframe 的第一段脚本：应用与父页面之间唯一的通道。
 * 负责回传就绪信号、控制台输出、运行错误、可交互元素数量，以及「点选元素」模式。
 */
export const BRIDGE_SCRIPT = `(function () {
  'use strict';
  var send = function (type, data) {
    try {
      window.parent.postMessage(Object.assign({ source: 'sprout-bridge', type: type }, data || {}), '*');
    } catch (e) {}
  };
  var safe = function (value) {
    if (typeof value === 'string') return value.length > 300 ? value.slice(0, 300) + '\\u2026' : value;
    try {
      var text = JSON.stringify(value);
      return text && text.length > 300 ? text.slice(0, 300) + '\\u2026' : String(text);
    } catch (e) {
      return String(value);
    }
  };
  ['log', 'info', 'warn', 'error'].forEach(function (level) {
    console[level] = function () {
      send('console', { level: level, args: Array.prototype.map.call(arguments, safe) });
    };
  });
  window.addEventListener('error', function (event) {
    var detail = event.error && event.error.message;
    send('error', {
      message: String(event.message || detail || '未知错误'),
      source: String(event.filename || ''),
      line: event.lineno || 0,
      col: event.colno || 0
    });
  });
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event.reason;
    send('error', { message: '未处理的 Promise 异常：' + String((reason && reason.message) || reason), source: '', line: 0, col: 0 });
  });
  var selectorFor = function (el) {
    if (el.id) return '#' + el.id;
    var parts = [];
    while (el && el.nodeType === 1 && el !== document.body) {
      var part = el.tagName.toLowerCase();
      var siblings = Array.prototype.filter.call(el.parentNode.children, function (c) { return c.tagName === el.tagName; });
      if (siblings.length > 1) part += ':' + (siblings.indexOf(el) + 1);
      parts.unshift(part);
      el = el.parentNode;
    }
    return parts.join(' > ');
  };
  var snippetOf = function (el) {
    var html = el.outerHTML;
    // 短元素原样带上；太长的（比如一整块列表）只留开标签和一段文字
    if (html.length <= 200) return html.slice(0, 600);
    var open = html.slice(0, html.indexOf('>') + 1);
    var text = (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
    return open + text + '\\u2026</' + el.tagName.toLowerCase() + '>';
  };
  document.addEventListener('click', function (event) {
    if (!window.__sproutPick) return;
    var el = event.target;
    if (!(el instanceof Element)) return;
    event.preventDefault();
    event.stopPropagation();
    send('pick', {
      selector: selectorFor(el),
      snippet: snippetOf(el),
      text: (el.textContent || '').trim().slice(0, 120)
    });
  }, true);
  var pickStyle = null;
  window.addEventListener('message', function (event) {
    if (event.source !== window.parent) return;
    var data = event.data;
    if (!data || data.type !== 'pickMode') return;
    window.__sproutPick = !!data.on;
    if (data.on && !pickStyle) {
      pickStyle = document.createElement('style');
      pickStyle.textContent = '.__sprout-hover { outline: 2px solid #16a34a !important; outline-offset: 2px; }';
      document.head.appendChild(pickStyle);
    }
    if (pickStyle) pickStyle.disabled = !data.on;
    document.documentElement.style.cursor = data.on ? 'crosshair' : '';
  });
  document.addEventListener('mouseover', function (event) {
    if (!window.__sproutPick || !(event.target instanceof Element)) return;
    var previous = document.querySelector('.__sprout-hover');
    if (previous) previous.classList.remove('__sprout-hover');
    if (event.target !== document.body) event.target.classList.add('__sprout-hover');
  }, true);
  var announce = function () {
    var count = document.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [onclick]').length;
    send('stats', {
      interactive: count,
      // 页面上能看到的文字有多少，用来判断是不是一片空白
      textLength: (document.body && document.body.innerText ? document.body.innerText : '').trim().length
    });
    send('ready');
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', announce);
  else announce();
})();`;
