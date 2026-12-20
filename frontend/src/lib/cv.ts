// ── Shared CV model, presets and A4 sheet renderer ─────────────────
// Used by both the builder (/resume) and the public preview (/cv) so
// the published profile and the builder always render identically.

export interface ExperienceItem {
    id: string;
    role: string;
    company: string;
    location: string;
    start: string;
    end: string;
    current: boolean;
    description: string;
}
export interface ProjectItem {
    id: string;
    name: string;
    link: string;
    description: string;
}
export interface EducationItem {
    id: string;
    degree: string;
    school: string;
    start: string;
    end: string;
}
export interface LanguageItem {
    id: string;
    name: string;
    level: string;
}
export interface CertificationItem {
    id: string;
    name: string;
    issuer: string;
    year: string;
}
export interface CVData {
    name: string;
    title: string;
    email: string;
    phone: string;
    location: string;
    website: string;
    github: string;
    linkedin: string;
    summary: string;
    experience: ExperienceItem[];
    projects: ProjectItem[];
    education: EducationItem[];
    skills: string[];
    languages: LanguageItem[];
    certifications: CertificationItem[];
    accent: string;
    photo: string | null;
    template: "classic" | "modern" | "ats";
    breaks: Record<string, boolean>;
}

export const SHEET_W = (210 / 25.4) * 96; // A4 width @96dpi ≈ 793.7
export const PAGE_CAP = (269 / 25.4) * 96 - 4; // A4 content height (297 − 28mm) − 4px slack

// uid mints ids for CV list items (DOM keying only, never security-sensitive).
// WebCrypto throughout (Math.random() is deliberately not used).
export const uid = (): string => {
    if (typeof crypto === "undefined") {
        throw new TypeError("WebCrypto is unavailable");
    }
    if (typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    const buf = new Uint32Array(4);
    crypto.getRandomValues(buf);
    return "id-" + Array.from(buf, (n) => n.toString(16).padStart(8, "0")).join("");
};

// ── DOM helpers (all user content is escaped via text nodes) ──
// applyAttrs writes an attribute map: "class" → className, `true` → empty
// attribute, null/false/undefined → skipped.
function applyAttrs(
    node: Element,
    attrs: Record<string, string | boolean | number | null>,
): void {
    for (const [key, value] of Object.entries(attrs)) {
        if (value === null || value === false || value === undefined) continue;
        if (key === "class") {
            node.className = String(value);
        } else if (value === true) {
            node.setAttribute(key, "");
        } else {
            node.setAttribute(key, String(value));
        }
    }
}

// appendChildren appends children, coercing strings into text nodes and
// skipping nullish entries.
function appendChildren(
    node: ParentNode,
    children: Array<Node | string | null | undefined>,
): void {
    for (const child of children) {
        if (child === null || child === undefined) continue;
        node.append(
            child instanceof Node
                ? child
                : document.createTextNode(String(child)),
        );
    }
}

export function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attrs?: Record<string, string | boolean | number | null> | null,
    ...children: Array<Node | string | null | undefined>
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (attrs) applyAttrs(node, attrs);
    appendChildren(node, children);
    return node;
}

export function bullets(text: string): string[] {
    return text
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
}

export function entryDate(start: string, end: string, current?: boolean) {
    const to = current ? "Present" : end.trim();
    if (start.trim() && to) return `${start.trim()} – ${to}`;
    return start.trim() || to || "";
}

// ── Preview rendering ──────────────────────────────────────────
type Sec = {
    col: "main" | "side";
    title: string;
    kind: "single" | "entry" | "pair";
    nodes: Node[];
};

type Unit = {
    node: Node;
    section: string;
    heading: boolean;
    kind: "heading" | "single" | "entry" | "pair";
};

type Measured = Unit & { h: number; t: number; b: number };

// Height added by a unit on top of the previous box's trailing margin
// (same collapse model as the browser).
function unitCost(m: Measured, pending: number): number {
    return Math.max(pending, m.t) - pending + m.h + m.b;
}

// needsBreakBefore decides whether a page break is required before placing
// `m`: an explicit "start on new page" always wins; otherwise break when
// the heading + first-item pair won't fit the remainder but does fit a
// fresh page.
function needsBreakBefore(
    m: Measured,
    pair: Measured | null,
    curLen: number,
    used: number,
    lastB: number,
    cap: number,
    forceBreak: (title: string) => boolean,
): boolean {
    if (m.heading && curLen > 0 && forceBreak(m.section)) return true;
    const pairCost = unitCost(m, lastB) + (pair ? unitCost(pair, m.b) : 0);
    // Only force a page break if the pair actually fits a fresh page.
    const pairFitsPage =
        !pair || m.t + m.h + Math.max(m.b, pair.t) + pair.h + pair.b <= cap + 0.5;
    return curLen > 0 && pairCost > cap - used && pairFitsPage;
}

// Greedy A4 pagination with the same keep-together rules as print:
// headings stay with their first item, entries/pairs are not split.
// `used` always includes the last box's trailing margin (collapsed
// against the next), matching how the browser sizes a page, this
// keeps the final line away from the printed page edge.
function paginate(
    ms: Measured[],
    cap: number,
    firstOffset = 0,
    topMargin = 0,
    forceBreak: (title: string) => boolean = () => false,
): Measured[][] {
    const pages: Measured[][] = [];
    let cur: Measured[] = [];
    let used = firstOffset;
    let lastB = topMargin;
    const add = (m: Measured) => {
        used += unitCost(m, lastB);
        cur.push(m);
        lastB = m.b;
    };
    const flush = () => {
        if (cur.length) pages.push(cur);
        cur = [];
        used = 0;
        lastB = 0;
    };
    for (let i = 0; i < ms.length; i++) {
        const m = ms[i];
        const pair = m.heading && i + 1 < ms.length ? ms[i + 1] : null;
        if (
            needsBreakBefore(
                m,
                pair,
                cur.length,
                used,
                lastB,
                cap,
                forceBreak,
            )
        )
            flush();
        add(m);
        if (pair) {
            add(pair);
            i++;
        }
    }
    flush();
    return pages;
}

// Height of a page's units (same collapse model as paginate).
function pageCost(ms: Measured[]): number {
    let used = 0;
    let lastB = 0;
    for (const m of ms) {
        used += unitCost(m, lastB);
        lastB = m.b;
    }
    return used;
}

// A final page carrying only a sliver of content reads as an
// accident. Pull it back when the previous page genuinely has room.
function rescueOrphan(
    pages: Measured[][],
    cap: number,
    forceBreak: (title: string) => boolean,
): Measured[][] {
    if (pages.length < 2) return pages;
    const last = pages.at(-1);
    const prev = pages.at(-2);
    if (!last || !prev) return pages;
    // Respect an explicit "start on new page" on that section.
    const first = last[0];
    const forced = first && first.heading && forceBreak(first.section);
    if (
        !forced &&
        last.length <= 4 &&
        pageCost(prev) + pageCost(last) <= cap + 0.5
    ) {
        prev.push(...last);
        pages.pop();
    }
    return pages;
}

// A section split across pages so that only its last item lands on
// the new page reads as an accident. Move the whole section there
// (heading + items stay together).
function pullSplitSection(pages: Measured[][]): Measured[][] {
    for (let p = pages.length - 1; p >= 1; p--) {
        const page = pages[p];
        const prev = pages[p - 1];
        if (!page.length || !prev.length) continue;
        const first = page[0];
        if (first.heading) continue; // section starts fresh: fine
        if (page.length !== 1) continue; // more content follows
        const idx = prev.findIndex((u) => u.section === first.section);
        if (idx === -1) continue;
        // A split section is always the last one on the previous page.
        const moved = prev.splice(idx);
        page.unshift(...moved);
    }
    return pages.filter((page) => page.length > 0);
}

// Append a run of same-kind nodes the way that kind renders.
function appendRun(target: HTMLElement, run: Measured[]): void {
    if (!run.length) return;
    const nodes = run.map((m) => m.node);
    if (run[0].kind === "entry") target.append(el("div", null, ...nodes));
    else if (run[0].kind === "pair")
        target.append(el("div", { class: "cv-pairgrid" }, ...nodes));
    else nodes.forEach((n) => target.append(n));
}

function mkColumns(main: Node, side: Node): HTMLElement {
    const cols = el("div", { class: "cv-cols" });
    cols.append(main, side);
    return cols;
}

// Group a page's units back into <section> blocks; a section that
// continues onto a new page simply re-opens without its heading.
function renderSectioned(ms: Measured[]): Node[] {
    const out: Node[] = [];
    let sec: HTMLElement | null = null;
    let curTitle = "";
    let run: Measured[] = [];
    const flushRun = () => {
        const target = sec;
        if (!target) {
            run = [];
            return;
        }
        appendRun(target, run);
        run = [];
    };
    for (const m of ms) {
        if (m.section !== curTitle || !sec) {
            flushRun();
            sec = el("section", { class: "cv-section" });
            out.push(sec);
            curTitle = m.section;
        }
        const target = sec as HTMLElement;
        if (m.heading) {
            target.append(m.node);
            continue;
        }
        if (m.kind === "single") {
            flushRun();
            target.append(m.node);
            continue;
        }
        if (run.length && run[0].kind !== m.kind) flushRun();
        run.push(m);
    }
    flushRun();
    return out;
}

// ── Section builders ─────────────────────────────────────────────
// Each builder returns null for an empty block, so renderSheetInto
// can collect them in canonical order and filter the nulls.

function expHasContent(e: ExperienceItem): boolean {
    return Boolean(
        e.role ||
            e.company ||
            e.location ||
            e.start ||
            e.end ||
            bullets(e.description).length,
    );
}

function buildSheetHead(data: CVData): HTMLElement | null {
    if (!data.name && !data.title && !data.summary) return null;
    const showPhoto = Boolean(data.photo) && data.template !== "ats";
    const head = el("header", {
        class: showPhoto ? "cv-sheet-head has-photo" : "cv-sheet-head",
    });
    const headText = el("div", { class: "cv-head-text" });
    headText.append(el("div", { class: "cv-headbar" }));
    if (showPhoto)
        head.append(el("img", { class: "cv-photo", src: data.photo, alt: "" }));
    if (data.name) headText.append(el("h1", { class: "cv-name" }, data.name));
    if (data.title)
        headText.append(el("p", { class: "cv-roletitle" }, data.title));
    const contact = [
        data.email,
        data.phone,
        data.location,
        data.website,
        data.github,
        data.linkedin,
    ].filter(Boolean);
    if (contact.length) {
        const line = el("p", { class: "cv-contact" });
        contact.forEach((c, i) => {
            if (i > 0)
                line.append(
                    el("span", { class: "sep", "aria-hidden": true }, "•"),
                );
            line.append(document.createTextNode(String(c)));
        });
        headText.append(line);
    }
    head.append(headText);
    return head;
}

// ── Shared section primitives ─────────────────────────────
function mkSec(
    col: Sec["col"],
    title: string,
    kind: Sec["kind"],
    nodes: Node[],
): Sec {
    return { col, title, kind, nodes };
}

function bulletList(lines: string[]): HTMLElement {
    const ul = el("ul", { class: "cv-bullets" });
    for (const l of lines) ul.append(el("li", null, l));
    return ul;
}

function companyPart(
    text: string | undefined,
    primary: string | undefined,
): Node | null {
    return text
        ? el("span", { class: "cv-entry-company" }, (primary ? " · " : "") + text)
        : null;
}

function entryHead(
    main: Node,
    start: string,
    end: string,
    current?: boolean,
): HTMLElement {
    const headLine = el("div", { class: "cv-entry-head" });
    headLine.append(main);
    const date = entryDate(start, end, current);
    if (date) headLine.append(el("span", { class: "cv-entry-date" }, date));
    return headLine;
}

function pairRow(name: string, meta: string | null): HTMLElement {
    return el(
        "div",
        { class: "cv-pair" },
        el("span", { class: "cv-pair-name" }, name),
        meta ? el("span", { class: "cv-pair-meta" }, meta) : null,
    );
}

function buildProfile(data: CVData): Sec | null {
    const text = data.summary.trim();
    if (!text) return null;
    // Split on newlines so multi-paragraph summaries render as separate <p>s.
    const nodes: Node[] = [];
    for (const para of text.split("\n")) {
        const t = para.trim();
        if (t) nodes.push(el("p", { class: "cv-para" }, t));
    }
    return mkSec("main", "Summary", "single", nodes);
}

function buildExperience(data: CVData): Sec | null {
    const items = data.experience.filter(expHasContent);
    if (!items.length) return null;
    const list: Node[] = [];
    for (const e of items) {
        const item = el("div", { class: "cv-entry" });
        item.append(
            entryHead(
                el(
                    "span",
                    { class: "cv-entry-main" },
                    e.role && el("strong", { class: "cv-entry-role" }, e.role),
                    companyPart(e.company, e.role),
                    e.location &&
                        el("span", { class: "cv-entry-loc" }, " · " + e.location),
                ),
                e.start,
                e.end,
                e.current,
            ),
        );
        const lines = bullets(e.description);
        if (lines.length) item.append(bulletList(lines));
        list.push(item);
    }
    return mkSec("main", "Experience", "entry", list);
}

function projectMain(p: ProjectItem): Node {
    return el(
        "span",
        { class: "cv-entry-main" },
        p.name && el("strong", { class: "cv-entry-role" }, p.name),
        companyPart(p.link, p.name),
    );
}

function projectDesc(p: ProjectItem): Node | null {
    if (!p.description.trim()) return null;
    const pLines = bullets(p.description);
    return pLines.length > 1
        ? bulletList(pLines)
        : el("p", { class: "cv-entry-desc" }, p.description.trim());
}

function buildProjectItem(p: ProjectItem): Node {
    const item = el("div", { class: "cv-entry" });
    item.append(projectMain(p));
    const desc = projectDesc(p);
    if (desc) item.append(desc);
    return item;
}

function buildProjects(data: CVData): Sec | null {
    const items = data.projects.filter(
        (p) => p.name || p.link || p.description,
    );
    if (!items.length) return null;
    const list: Node[] = [];
    for (const p of items) list.push(buildProjectItem(p));
    return mkSec("main", "Selected Projects", "entry", list);
}

function buildEducation(data: CVData): Sec | null {
    const items = data.education.filter(
        (e) => e.degree || e.school || e.start || e.end,
    );
    if (!items.length) return null;
    const list: Node[] = [];
    for (const e of items)
        list.push(
            el(
                "div",
                { class: "cv-entry" },
                entryHead(
                    el(
                        "span",
                        { class: "cv-entry-main" },
                        e.degree &&
                            el("strong", { class: "cv-entry-role" }, e.degree),
                        companyPart(e.school, e.degree),
                    ),
                    e.start,
                    e.end,
                ),
            ),
        );
    return mkSec("side", "Education", "entry", list);
}

function buildSkills(data: CVData): Sec | null {
    if (!data.skills.length) return null;
    const chips = el("div", { class: "cv-chips" });
    for (const s of data.skills) {
        const colon = s.indexOf(":");
        if (colon > 0) {
            chips.append(
                el(
                    "span",
                    { class: "cv-chip cv-chip-group" },
                    el("b", { class: "cv-chip-label" }, s.slice(0, colon + 1)),
                    s.slice(colon + 1),
                ),
            );
        } else {
            chips.append(el("span", { class: "cv-chip" }, s));
        }
    }
    return mkSec("side", "Skills", "single", [chips]);
}

function buildLanguages(data: CVData): Sec | null {
    const items = data.languages.filter((l) => l.name || l.level);
    if (!items.length) return null;
    const pairs: Node[] = items.map((l) => pairRow(l.name || "", l.level || null));
    return mkSec("side", "Languages", "pair", pairs);
}

function buildCertifications(data: CVData): Sec | null {
    const items = data.certifications.filter(
        (c) => c.name || c.issuer || c.year,
    );
    if (!items.length) return null;
    const certMeta = (c: CertificationItem): string | null => {
        const parts = [c.issuer, c.year].filter(Boolean);
        return parts.length ? parts.join(" · ") : null;
    };
    const pairs: Node[] = items.map((c) => pairRow(c.name || "", certMeta(c)));
    return mkSec("side", "Licenses & Certifications", "pair", pairs);
}

// ── Layout, measurement, pagination ──────────────────────────────

function mkUnits(s: Sec): Unit[] {
    return [
        {
            node: el("h3", null, s.title),
            section: s.title,
            heading: true,
            kind: "heading",
        },
        ...s.nodes.map((n): Unit => ({
            node: n,
            section: s.title,
            heading: false,
            kind: s.kind,
        })),
    ];
}

function attachMeasured(box: Element, ss: Sec[], units: Unit[]): void {
    let i = 0;
    for (const s of ss) {
        const sec = el("section", { class: "cv-section" });
        sec.append(units[i].node); // heading
        if (s.kind === "pair") {
            const grid = el("div", { class: "cv-pairgrid" });
            for (const n of s.nodes) grid.append(n);
            sec.append(grid);
        } else {
            for (const n of s.nodes) sec.append(n);
        }
        box.append(sec);
        i += 1 + s.nodes.length;
    }
}

function unitTopMargin(u: Unit, node: HTMLElement): number {
    const target = u.heading ? node.parentElement ?? node : node;
    return Number.parseFloat(getComputedStyle(target).marginTop) || 0;
}

function toMeasured(units: Unit[]): Measured[] {
    return units.map((u) => {
        const node = u.node as HTMLElement;
        const cs = getComputedStyle(node);
        return {
            ...u,
            h: node.offsetHeight,
            t: unitTopMargin(u, node),
            b: Number.parseFloat(cs.marginBottom) || 0,
        };
    });
}

function paginateColumn(
    sheet: HTMLElement,
    headNode: HTMLElement | null,
    secs: Sec[],
    mainSecs: Sec[],
    sideSecs: Sec[],
    modern: boolean,
    wantsBreak: (title: string) => boolean,
): { mainPages: Measured[][]; sidePages: Measured[][] } {
    const mainUnits = mainSecs.flatMap(mkUnits);
    const sideUnits = sideSecs.flatMap(mkUnits);
    // Single-column templates flow every section in canonical order.
    const singleUnits = modern ? mainUnits : secs.flatMap(mkUnits);

    // Measure units at their final width (exact final structure).
    const measureBox = el("div", { class: "cv-measure" });
    if (headNode) measureBox.append(headNode);
    if (modern) {
        const mainC = el("div", { class: "cv-col-main" });
        attachMeasured(mainC, mainSecs, mainUnits);
        const sideC = el("div", { class: "cv-col-side" });
        attachMeasured(sideC, sideSecs, sideUnits);
        measureBox.append(mkColumns(mainC, sideC));
    } else {
        attachMeasured(measureBox, secs, singleUnits);
    }
    sheet.append(measureBox);

    const headMs = headNode
        ? {
              h: headNode.offsetHeight,
              t: Number.parseFloat(getComputedStyle(headNode).marginTop) || 0,
              b: Number.parseFloat(getComputedStyle(headNode).marginBottom) || 0,
          }
        : null;
    measureBox.remove();

    const firstOffset = headMs ? headMs.t + headMs.h + headMs.b : 0;
    const topMargin = headMs ? headMs.b : 0;
    const paginateAll = (ms: Measured[]): Measured[][] =>
        pullSplitSection(
            rescueOrphan(
                paginate(ms, PAGE_CAP, firstOffset, topMargin, wantsBreak),
                PAGE_CAP,
                wantsBreak,
            ),
        );

    return {
        mainPages: paginateAll(toMeasured(singleUnits)),
        sidePages: modern ? paginateAll(toMeasured(sideUnits)) : [],
    };
}

function renderPages(
    sheet: HTMLElement,
    headNode: HTMLElement | null,
    modern: boolean,
    mainPages: Measured[][],
    sidePages: Measured[][],
): void {
    const total = Math.max(mainPages.length, sidePages.length, 1);
    const pageEls: HTMLElement[] = [];
    for (let k = 0; k < total; k++) {
        const page = el("div", { class: "cv-a4" });
        page.append(el("span", { class: "cv-a4-num" }, String(k + 1)));
        if (k === 0 && headNode) page.append(headNode);
        if (modern) {
            const mainC = el("div", { class: "cv-col-main" });
            mainC.append(...renderSectioned(mainPages[k] ?? []));
            const sideC = el("div", { class: "cv-col-side" });
            sideC.append(...renderSectioned(sidePages[k] ?? []));
            page.append(mkColumns(mainC, sideC));
        } else {
            page.append(...renderSectioned(mainPages[k] ?? []));
        }
        pageEls.push(page);
    }
    sheet.replaceChildren(...pageEls);
}

function renderEmptySheet(sheet: HTMLElement): void {
    const page = el("div", { class: "cv-a4" });
    page.append(el("span", { class: "cv-a4-num" }, "1"));
    page.append(
        el(
            "div",
            { class: "cv-sheet-empty" },
            el("strong", null, "Your CV preview"),
            el(
                "p",
                null,
                "Start filling the form on the left, or press “Load my data” to pre-fill your profile.",
            ),
        ),
    );
    sheet.replaceChildren(page);
}

/**
 * Accent → contrast-safe equivalent on the white sheet.
 * The old default #6366f1 (indigo-600) sits exactly on the WCAG 4.5:1
 * borderline (4.51:1), which strict auditors flag. Remap any saved data
 * still carrying it to the current default (#4f46e5 = 6.29:1).
 */
const LEGACY_ACCENT: Record<string, string> = {
    "#6366f1": "#4f46e5",
};

/**
 * Render a full A4-paginated sheet into `sheet`.
 * The caller is responsible for any scaling/fitting afterwards.
 */
export function renderSheetInto(sheet: HTMLElement, data: CVData): void {
    sheet.style.setProperty("--cv-accent", LEGACY_ACCENT[data.accent] ?? data.accent);
    sheet.classList.toggle("ats", data.template === "ats");

    const headNode = buildSheetHead(data);
    const secs = [
        buildProfile(data),
        buildExperience(data),
        buildSkills(data),
        buildProjects(data),
        buildCertifications(data),
        buildEducation(data),
        buildLanguages(data),
    ].filter((s): s is Sec => s !== null);

    // Canonical order ATS parsers expect.
    if (data.template === "ats") {
        const order: Record<string, number> = {
            Profile: 0,
            "Summary": 0,
            "Experience": 1,
            Skills: 2,
            "Selected Projects": 3,
            Certifications: 4,
            "Licenses & Certifications": 4,
            Education: 5,
            Languages: 6,
        };
        secs.sort((a, b) => (order[a.title] ?? 9) - (order[b.title] ?? 9));
    }
    const mainSecs = secs.filter((s) => s.col === "main");
    const sideSecs = secs.filter((s) => s.col === "side");
    const modern = data.template === "modern" && sideSecs.length > 0;

    if (!headNode && secs.length === 0) {
        renderEmptySheet(sheet);
        return;
    }

    const wantsBreak = (t: string) => data.breaks[t] === true;
    const { mainPages, sidePages } = paginateColumn(
        sheet,
        headNode,
        secs,
        mainSecs,
        sideSecs,
        modern,
        wantsBreak,
    );
    renderPages(sheet, headNode, modern, mainPages, sidePages);
}
// ── Preset: Traipoap Hunthong ("Load my data") EN / TH versions ──
export function presetShared(): Pick<
    CVData,
    | "email"
    | "phone"
    | "website"
    | "github"
    | "linkedin"
    | "skills"
    | "certifications"
    | "accent"
    | "photo"
    | "template"
    | "breaks"
> {
    return {
        email: "traipoap@hotmail.com",
        phone: "+66 80 638 0921",
        website: "portfolio.traipoap.com",
        github: "github.com/traipoap",
        linkedin: "linkedin.com/in/traipoap-hunthong",
        skills: [
          "Cloud & Infrastructure: AWS (CloudFront, S3, IAM, ACM, Secrets Manager, VPC), VMware NSX, OpenStack, Proxmox VE",
          "Kubernetes & Platform: Kubernetes, K3s, Cilium CNI, Docker, Helm, Kustomize, Argo CD, Istio CNI, Gateway API, External Secrets Operator",
          "CI/CD & DevSecOps: GitHub Actions, SonarQube, Gitleaks, Trivy, cosign, Sigstore, GHCR",
          "Infrastructure as Code & Automation: Terraform, Ansible, Bash, Python",
          "Observability: Prometheus, Grafana, Loki, OpenTelemetry Collector, Zabbix, Vector, Quickwit, Tempo",
          "Networking & Storage: OSI model, Cisco L2/L3, BGP, VLAN, IPv4/IPv6, HAProxy, NFS, Garage S3, Cloudflare Tunnel",
          "Operating Systems: Linux (Debian, Ubuntu)",
        ],
        certifications: [
            {
                id: uid(),
                name: "CKA: Certified Kubernetes Administrator",
                issuer: "Linux Foundation",
                year: "Issued 2026 · Expires 2028",
            },
            {
                id: uid(),
                name: "CKAD: Certified Kubernetes Application Developer",
                issuer: "Linux Foundation",
                year: "Issued 2026 · Expires 2028",
            },
        ],
        accent: "#4f46e5",
        photo: null,
        template: "classic",
        breaks: {},
    };
}

type SampleContent = Pick<
    CVData,
    | "name"
    | "title"
    | "location"
    | "summary"
    | "experience"
    | "projects"
    | "education"
    | "languages"
>;

function sampleData(c: SampleContent): CVData {
    return { ...presetShared(), ...c };
}

export function sampleDataEN(): CVData {
    return sampleData({
        name: "Traipoap Hunthong",
        title: "Infrastructure Engineer | Cloud-Native Platforms | DevSecOps",
        location: "Nonthaburi, Thailand",
        summary:
            "Infrastructure and Network Operations Engineer with 6+ years of experience in production infrastructure, private cloud networking, incident management, and automation. CKA and CKAD certified, with hands-on experience engineering highly available Kubernetes platforms using Terraform and Ansible.\nExperienced in implementing GitOps workflows, CI/CD pipelines with integrated security controls, containerized applications, and cloud-native monitoring through self-managed projects. Strong foundation in Linux, networking, hybrid cloud infrastructure, and troubleshooting, with a focus on DevSecOps and Infrastructure Platform Engineering.",
        experience: [
            {
                id: uid(),
                role: "Network Administrator (Tier-2)",
                company:
                    "360 Bizmate Co., Ltd. (NT, National Telecom)",
                location: "",
                start: "Jan 2022",
                end: "",
                current: true,
                description:
                    "Provided Tier-2 network support, resolving L1 escalations, analyzing incident data, performing root-cause investigations, and coordinating with L1 teams and L3 vendors under service SLAs.\nOperated the private-cloud network layer in day-2 operations, supporting VMware NSX networking (load balancing and NAT) and Cisco L2/L3 infrastructure (VLAN, BGP, IPv4/IPv6) for hybrid-cloud services operating under a 99.99% availability SLA.\nExecuted network Change and Service Requests, including VLAN provisioning and reconfiguration, and maintained device configuration backups after changes.\nSupported multi-tenant OpenStack cloud services through a self-service portal, including VPC, VPN, ELB, ACL, security groups, NAT, and EIP.\nTrained Tier-1 engineers on network troubleshooting and operational procedures; prepared monthly infrastructure utilization reports.\nMaintained the Zabbix monitoring stack and applied security patches for published CVEs. Automated network-switch health checks with Ansible and built a scheduled license/EOL tracking workflow with Telegram notifications.\nResolved an IPv6 policy conflict by disabling IPv6 auto-configuration where required, restoring firewall policy compliance.",
            },
            {
                id: uid(),
                role: "NOC (Network Operation Center)",
                company:
                    "360 Bizmate Co., Ltd. (NT, National Telecom)",
                location: "",
                start: "Oct 2020",
                end: "Dec 2021",
                current: false,
                description:
                    "Monitored systems, networks, and security infrastructure across a 5,000+ VM production environment.\nIncident management: initial troubleshooting and root-cause identification, resolving where possible and escalating to Tier-2 Engineers when needed.\Processed 85–100 service requests daily through a ticketing system, following standard operating procedures in a 24×7, three-shift operation.\nPrepared operational reports as assigned.",
            },
        ],
        projects: [
            {
                id: uid(),
                name: "DevSecOps CI/CD · Google Microservices Demo (12 services)",
                link:
                    "Live: https://microservices-demo.traipoap.com/ · Repo: microservices-demo",
                description:
                    "Built a production-style DevSecOps pipeline using GitHub Actions for a 12-service, 5-language microservices application (Go, C#, Node.js, Python, and Java).\nSecurity gates: Gitleaks full-history scanning, per-service SonarQube SAST quality gates, and Trivy filesystem and container image scanning for vulnerabilities, misconfigurations, and secrets. Blocked releases according to defined CRITICAL/HIGH severity policies and uploaded SARIF results to GitHub Code Scanning.\nPipeline optimization: implemented per-service change detection, parallel builds, Go/NuGet/Buildx caching, least-privilege permissions, and concurrency controls with superseded workflow cancellation.\nRelease automation: built SHA-tagged images and pushed them to GHCR via GitHub Actions; signed images using keyless cosign with Sigstore OIDC. Promoted successfully validated service versions through a GitOps workflow, with Argo CD automatic synchronization.",
            },
            {
                id: uid(),
                name: "Cloud-Native Infrastructure Platform · Self-Managed Homelab",
                link: "Repo: infra · argocd-bootstrap",
                description:
                    "Engineered an end-to-end cloud-native platform spanning infrastructure provisioning, Kubernetes, GitOps, CI/CD, observability, and disaster recovery in a self-managed, production-like homelab.\nAutomated Kubernetes high availability infrastructure on Proxmox using Terraform (VM templates and HCP remote state) and six idempotent Ansible playbooks. Provisioned a super-node (HAProxy L7, NFS, and S3), three control-plane nodes with an etcd quorum, and three worker nodes in under one hour.\nImplemented GitOps using Argo CD as the source of truth, with automated drift reconciliation; integrated Cilium CNI, Istio ambient mesh, Istio CNI, Gateway API, and External Secrets Operator with AWS Secrets Manager.\nBuilt CI/CD pipelines for Go/Gin APIs, an Astro dashboard, and portfolio applications using multi-stage non-root Docker images, GitHub Actions, Gitleaks, SonarQube, Trivy, GHCR, and cosign, with automated Argo CD deployments.\nImplemented observability using Prometheus and Grafana for metrics, OpenTelemetry Collector and Loki for logs, and Tempo for distributed tracing.\nDesigned and tested multi-region disaster recovery using CloudFront, a primary Kubernetes-backed origin, and S3 static-site fallback across AWS regions, with monthly failover exercises.",
          },
            {
                id: uid(),
                name: "Cluster-Aware AI Agent · Self-Hosted Local LLM on Kubernetes",
                link:
                    "Live: https://agent.traipoap.com/ · Repo: local-k8s-ai-agent",
                description:
                    "Built a cluster-aware, read-only AI agent on Kubernetes that reads live pods, events, and logs (RAG pattern) to deliver grounded diagnostics of the actual cluster state, powered by a fully self-hosted local LLM (Qwen3.5 4B via Ollama) no API keys, no data leaving the cluster.\nEnforced least-privilege security with a read-only ServiceAccount RBAC (get/list only): the agent can observe but never modify the cluster, even if the model hallucinates.\nAutomated the full GitOps pipeline: GitHub Actions container builds → ArgoCD Image Updater writes image tags back to Git → ArgoCD auto-syncs the cluster, exposed via FastAPI REST endpoints (/ask, /diagnose) and a chat UI.",
            },
        ],
        education: [
            {
                id: uid(),
                degree: "B.Sc. in Computer Science",
                school: "Rajamangala University of Technology Phranakorn",
                start: "Aug 2014",
                end: "May 2018",
            },
        ],
        languages: [
            { id: uid(), name: "Thai", level: "Native" },
            {
                id: uid(),
                name: "English",
                level: "Basic",
            },
        ],
    });
}
