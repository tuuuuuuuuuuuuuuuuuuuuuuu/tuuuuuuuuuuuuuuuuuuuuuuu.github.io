/* Small standalone runner for the site's x-dc components, built on Preact. */
(function () {
  'use strict';
  var P = window.preact, h = P.h, Component = P.Component;
  var REG = window.DC_COMPONENTS || {};
  var HOLE = /\{\{\s*([\s\S]*?)\s*\}\}/g;
  var BOOL = { muted: 1, autoplay: 1, loop: 1, playsinline: 1, controls: 1, disabled: 1, checked: 1, readonly: 1, required: 1, multiple: 1, selected: 1, open: 1, allowfullscreen: 1, novalidate: 1, inert: 1, defer: 1, async: 1 };
  var RENAME = { ondoubleclick: 'ondblclick' };

  function literal(expr) {
    if (expr === 'true') return { v: true };
    if (expr === 'false') return { v: false };
    if (expr === 'null') return { v: null };
    if (/^-?\d+(\.\d+)?$/.test(expr)) return { v: Number(expr) };
    if (/^(['"]).*\1$/.test(expr)) return { v: expr.slice(1, -1) };
    return null;
  }
  function parseParts(str) {
    var parts = [], last = 0, m;
    HOLE.lastIndex = 0;
    while ((m = HOLE.exec(str))) {
      if (m.index > last) parts.push(str.slice(last, m.index));
      var lit = literal(m[1]);
      parts.push(lit ? lit : { p: m[1].split('.') });
      last = HOLE.lastIndex;
    }
    if (last < str.length) parts.push(str.slice(last));
    return parts;
  }
  function look(scope, path) {
    var v = scope[path[0]];
    for (var i = 1; i < path.length; i++) { if (v == null) return undefined; v = v[path[i]]; }
    return v;
  }
  function val(part, scope) { return typeof part === 'string' ? part : ('v' in part ? part.v : look(scope, part.p)); }
  function evalParts(parts, scope, raw) {
    if (raw && parts.length === 1 && typeof parts[0] !== 'string') return val(parts[0], scope);
    var s = '';
    for (var i = 0; i < parts.length; i++) { var v = val(parts[i], scope); if (v != null && v !== false) s += String(v); }
    return s;
  }
  function camel(n) { return n.replace(/-([a-z])/g, function (_, c) { return c.toUpperCase(); }); }

  function convert(nodes) {
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.nodeType === 3) { out.push({ t: 'x', parts: parseParts(n.nodeValue) }); continue; }
      if (n.nodeType !== 1) continue;
      var tag = n.localName;
      if (tag === 'sc-for') { out.push({ t: 'for', list: parseParts(n.getAttribute('list') || ''), as: n.getAttribute('as') || 'item', kids: convert(n.content ? n.content.childNodes : n.childNodes) }); continue; }
      if (tag === 'sc-if') { out.push({ t: 'if', value: parseParts(n.getAttribute('value') || ''), kids: convert(n.childNodes) }); continue; }
      if (tag === 'dc-import') {
        var ia = [];
        for (var j = 0; j < n.attributes.length; j++) {
          var a = n.attributes[j];
          if (a.name === 'name' || a.name.indexOf('hint-') === 0) continue;
          ia.push({ n: camel(a.name), parts: parseParts(a.value) });
        }
        out.push({ t: 'imp', name: n.getAttribute('name'), attrs: ia });
        continue;
      }
      var attrs = [];
      for (var k = 0; k < n.attributes.length; k++) {
        var at = n.attributes[k], nm = at.name;
        if (nm.indexOf('hint-') === 0) continue;
        nm = RENAME[nm] || nm;
        if (BOOL[nm] && (at.value === '' || at.value === nm)) { attrs.push({ n: nm, parts: [{ v: true }] }); continue; }
        attrs.push({ n: nm, parts: parseParts(at.value) });
      }
      var kids = tag === 'template' ? n.content.childNodes : n.childNodes;
      out.push({ t: 'el', tag: tag, attrs: attrs, kids: convert(kids) });
    }
    return out;
  }

  function renderList(ir, scope, outArr) {
    for (var i = 0; i < ir.length; i++) {
      var n = ir[i];
      if (n.t === 'x') { var s = evalParts(n.parts, scope, false); if (s !== '') outArr.push(s); }
      else if (n.t === 'el') {
        var props = {};
        for (var j = 0; j < n.attrs.length; j++) { var a = n.attrs[j]; var v = evalParts(a.parts, scope, true); if (v !== undefined) props[a.n] = v; }
        var kids = [];
        renderList(n.kids, scope, kids);
        outArr.push(h.apply(null, [n.tag, props].concat(kids)));
      } else if (n.t === 'if') {
        if (evalParts(n.value, scope, true)) renderList(n.kids, scope, outArr);
      } else if (n.t === 'for') {
        var list = evalParts(n.list, scope, true);
        if (list && typeof list.length === 'number') {
          for (var k = 0; k < list.length; k++) {
            var sc = Object.create(scope); sc[n.as] = list[k]; sc.$index = k;
            renderList(n.kids, sc, outArr);
          }
        }
      } else if (n.t === 'imp') {
        var def = get(n.name);
        if (!def) continue;
        var pr = Object.assign({}, def.defaults);
        for (var m = 0; m < n.attrs.length; m++) { var at = n.attrs[m]; pr[at.n] = evalParts(at.parts, scope, true); }
        outArr.push(h(def.Cls, pr));
      }
    }
    return outArr;
  }

  var heads = {};
  function helmet(html) {
    if (!html || heads[html]) return;
    heads[html] = 1;
    var t = document.createElement('template');
    t.innerHTML = html;
    Array.prototype.forEach.call(t.content.children, function (el) {
      var key = el.outerHTML;
      if (heads[key]) return;
      heads[key] = 1;
      document.head.appendChild(el.cloneNode(true));
    });
  }

  var built = {};
  function get(name) {
    if (built[name]) return built[name];
    var src = REG[name];
    if (!src) { console.warn('missing component', name); return null; }
    helmet(src.helmet);
    var t = document.createElement('template');
    t.innerHTML = src.tpl;
    var ir = convert(t.content.childNodes);
    var Base = function DCLogic(props, ctx) { Component.call(this, props, ctx); this.state = this.state || {}; };
    Base.prototype = Object.create(Component.prototype);
    Base.prototype.constructor = Base;
    Base.prototype.render = function () {
      var vals = this.renderVals ? this.renderVals() : {};
      var out = renderList(ir, vals || {}, []);
      return out.length === 1 ? out[0] : h(P.Fragment, null, out);
    };
    var Cls;
    try { Cls = new Function('DCLogic', src.script + '\n;return Component;')(Base); }
    catch (e) { console.error('component ' + name, e); Cls = Base; }
    built[name] = { Cls: Cls, defaults: src.defaults || {} };
    return built[name];
  }

  window.DC = {
    mount: function (opts) {
      var root = document.getElementById('app');
      var cur = null;
      function pick() {
        var mobile = opts.mobile && window.innerWidth <= (opts.bp || 600);
        var name = mobile ? opts.mobile : opts.desktop;
        if (name === cur) return;
        cur = name;
        var def = get(name);
        P.render(null, root);
        P.render(h(def.Cls, Object.assign({}, def.defaults)), root);
      }
      pick();
      var tm;
      window.addEventListener('resize', function () { clearTimeout(tm); tm = setTimeout(pick, 200); });
    }
  };
})();
