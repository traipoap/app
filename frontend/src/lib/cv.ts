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
// WebCrypto throughout — Math.random() is deliberately not used.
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
// against the next), matching how the browser sizes a page — this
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
// accident — pull it back when the previous page genuinely has room.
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
// the new page reads as an accident — move the whole section there
// (heading + items stay together).
function pullSplitSection(pages: Measured[][]): Measured[][] {
    for (let p = pages.length - 1; p >= 1; p--) {
        const page = pages[p];
        const prev = pages[p - 1];
        if (!page.length || !prev.length) continue;
        const first = page[0];
        if (first.heading) continue; // section starts fresh — fine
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

function buildProfile(data: CVData): Sec | null {
    if (!data.summary.trim()) return null;
    return {
        col: "main",
        title: "Professional Summary",
        kind: "single",
        nodes: [el("p", { class: "cv-para" }, data.summary.trim())],
    };
}

function buildExperience(data: CVData): Sec | null {
    const items = data.experience.filter(expHasContent);
    if (!items.length) return null;
    const list: Node[] = [];
    for (const e of items) {
        const item = el("div", { class: "cv-entry" });
        const headLine = el("div", { class: "cv-entry-head" });
        headLine.append(
            el(
                "span",
                { class: "cv-entry-main" },
                e.role && el("strong", { class: "cv-entry-role" }, e.role),
                e.company &&
                    el(
                        "span",
                        { class: "cv-entry-company" },
                        (e.role ? " · " : "") + e.company,
                    ),
                e.location &&
                    el("span", { class: "cv-entry-loc" }, " · " + e.location),
            ),
            entryDate(e.start, e.end, e.current) &&
                el(
                    "span",
                    { class: "cv-entry-date" },
                    entryDate(e.start, e.end, e.current),
                ),
        );
        item.append(headLine);
        const lines = bullets(e.description);
        if (lines.length) {
            const ul = el("ul", { class: "cv-bullets" });
            for (const l of lines) ul.append(el("li", null, l));
            item.append(ul);
        }
        list.push(item);
    }
    return { col: "main", title: "Experience", kind: "entry", nodes: list };
}

function projectMain(p: ProjectItem): Node {
    const nodes: Node[] = [];
    if (p.name) nodes.push(el("strong", { class: "cv-entry-role" }, p.name));
    if (p.link)
        nodes.push(
            el("span", { class: "cv-entry-company" }, (p.name ? " · " : "") + p.link),
        );
    return el("span", { class: "cv-entry-main" }, ...nodes);
}

function projectDesc(p: ProjectItem): Node | null {
    if (!p.description.trim()) return null;
    const pLines = bullets(p.description);
    if (pLines.length > 1) {
        const ul = el("ul", { class: "cv-bullets" });
        for (const l of pLines) ul.append(el("li", null, l));
        return ul;
    }
    return el("p", { class: "cv-entry-desc" }, p.description.trim());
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
    return { col: "main", title: "Personal Projects", kind: "entry", nodes: list };
}

function buildEducation(data: CVData): Sec | null {
    const items = data.education.filter(
        (e) => e.degree || e.school || e.start || e.end,
    );
    if (!items.length) return null;
    const list: Node[] = [];
    for (const e of items) {
        list.push(
            el(
                "div",
                { class: "cv-entry" },
                el(
                    "div",
                    { class: "cv-entry-head" },
                    el(
                        "span",
                        { class: "cv-entry-main" },
                        e.degree &&
                            el("strong", { class: "cv-entry-role" }, e.degree),
                        e.school &&
                            el(
                                "span",
                                { class: "cv-entry-company" },
                                (e.degree ? " · " : "") + e.school,
                            ),
                    ),
                    entryDate(e.start, e.end) &&
                        el(
                            "span",
                            { class: "cv-entry-date" },
                            entryDate(e.start, e.end),
                        ),
                ),
            ),
        );
    }
    return { col: "side", title: "Education", kind: "entry", nodes: list };
}

function buildSkills(data: CVData): Sec | null {
    if (!data.skills.length) return null;
    const chips = el("div", { class: "cv-chips" });
    for (const s of data.skills)
        chips.append(el("span", { class: "cv-chip" }, s));
    return { col: "side", title: "Skills", kind: "single", nodes: [chips] };
}

function buildLanguages(data: CVData): Sec | null {
    const items = data.languages.filter((l) => l.name || l.level);
    if (!items.length) return null;
    const pairs: Node[] = [];
    for (const l of items)
        pairs.push(
            el(
                "div",
                { class: "cv-pair" },
                el("span", { class: "cv-pair-name" }, l.name || "—"),
                l.level ? el("span", { class: "cv-pair-meta" }, l.level) : null,
            ),
        );
    return { col: "side", title: "Languages", kind: "pair", nodes: pairs };
}

function buildCertifications(data: CVData): Sec | null {
    const items = data.certifications.filter(
        (c) => c.name || c.issuer || c.year,
    );
    if (!items.length) return null;
    const pairs: Node[] = [];
    for (const c of items)
        pairs.push(
            el(
                "div",
                { class: "cv-pair" },
                el("span", { class: "cv-pair-name" }, c.name || "—"),
                [c.issuer, c.year].filter(Boolean).length
                    ? el(
                          "span",
                          { class: "cv-pair-meta" },
                          [c.issuer, c.year].filter(Boolean).join(" · "),
                      )
                    : null,
            ),
        );
    return {
        col: "side",
        title: "Licenses & Certifications",
        kind: "pair",
        nodes: pairs,
    };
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
        const cols = el("div", { class: "cv-cols" });
        const mainC = el("div", { class: "cv-col-main" });
        attachMeasured(mainC, mainSecs, mainUnits);
        const sideC = el("div", { class: "cv-col-side" });
        attachMeasured(sideC, sideSecs, sideUnits);
        cols.append(mainC, sideC);
        measureBox.append(cols);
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
            const cols = el("div", { class: "cv-cols" });
            const mainC = el("div", { class: "cv-col-main" });
            mainC.append(...renderSectioned(mainPages[k] ?? []));
            const sideC = el("div", { class: "cv-col-side" });
            sideC.append(...renderSectioned(sidePages[k] ?? []));
            cols.append(mainC, sideC);
            page.append(cols);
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
 * borderline (4.51:1), which strict auditors flag — remap any saved data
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
            "Professional Summary": 0,
            Experience: 1,
            Skills: 2,
            "Personal Projects": 3,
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
// ── Preset: Traipoap Hunthong ("Load my data") — EN / TH versions ──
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
        linkedin: "linkedin.com/in/traipoap",
        skills: [
            "Kubernetes / K8s / K3s",
            "Helm / Kustomize / ArgoCD",
            "Istio / Kiali / Gateway API",
            "External Secrets Operator",
            "Terraform / Ansible",
            "Proxmox VE / OpenStack (VPC / VPN / ELB / ACL / Security Groups / NAT / EIP)",
            "VMware (NSX / Avi / Load Balancing)",
            "Cisco (L2/L3, BGP, VLAN, IPv6)",
            "AWS (CloudFront / Lambda / ECR / S3 / IAM / ACM / Secrets Manager) / GHCR / CCE",
            "GitHub Actions / Docker (multi-stage builds) / Docker Compose",
            "Vector / Quickwit / Loki",
            "OpenTelemetry / OTel Collector / Grafana Tempo",
            "Prometheus / Grafana / Zabbix",
            "Trivy / Gitleaks / SonarQube",
            "HAProxy / Keepalived / WAF",
            "NFS / Garage (S3)",
            "Cloudflare Tunnel / Tailscale",
            "Go / Python / Bash",
            "Incident investigation & root-cause analysis",
            "Linux / Debian / Ubuntu",
        ],
        certifications: [
            {
                id: uid(),
                name: "CKA: Certified Kubernetes Administrator",
                issuer: "Linux Foundation",
                year: "2026 – 2028",
            },
            {
                id: uid(),
                name: "CKAD: Certified Kubernetes Application Developer",
                issuer: "Linux Foundation",
                year: "2026 – 2028",
            },
        ],
        accent: "#4f46e5",
        photo: null,
        template: "classic",
        breaks: {},
    };
}

export function sampleDataEN(): CVData {
    return {
        name: "Traipoap Hunthong",
        title: "Infrastructure Engineer | DevSecOps & Platform Engineering",
        location: "Nonthaburi, Thailand",
        ...presetShared(),
        summary:
            "Infrastructure and Network Operation with 6 years of experience in production infrastructure operations, private-cloud networking, incident management, and automation. CKA and CKAD certified, with hands-on experience building highly available Kubernetes platforms using Terraform, Ansible, and K3s. Experienced in implementing GitOps workflows, CI/CD pipelines with integrated security scanning, and cloud-native observability through personal infrastructure projects. Strong foundation in Linux, networking, infrastructure automation, and troubleshooting, seeking to contribute to DevSecOps and Platform Engineering projects.",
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
                    "Owned the private-cloud network layer in day-2 operations: VMware NSX and VCF networking (NSX, Avi, IPsec VPN), and Cisco L2/L3 VLAN, routing (BGP), load balancing, IPv6 with configuration backups on every change.\nRan day-2 support for user-facing OpenStack services via a multi-tenant self-service portal (one per government agency): VPC, VPN, ELB, ACL, security groups, NAT, EIP.\nDelivered 99.99% hybrid-cloud and 99.95% multi-cloud uptime SLAs across GIN (Government Information Network), Public, and Private/VPN access, 24×7.\nOwned Tier-2 incident escalation, with root-cause analysis, vendor/team coordination to keep SLAs.\nManaged the Zabbix stack, including patching against published CVEs; proactive north-south monitoring catches issues east-west alerts miss, reducing MTTR.\nAutomated PSU (power supply) checks for network switches with Ansible, replacing daily manual checks.\nBuilt a scheduled hardware lifecycle automation (Google Apps Script): parses CSV license/EOL records, flags expirations, alerts via Telegram.\nExecuted system changes (load balancing, routing, VLAN) with configuration backups.\nResolved IPv6 policy conflicts by disabling auto-configuration (the IPv6 default) and restoring firewall compliance.\nWorked with the customer on integrating their systems with the cloud Load Balancer.\nTrained Tier-1 staff and prepared monthly utilization reports for NT.",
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
                    "Monitored a 5,000+ VM production environment across System, Network, and Security.\nHandled 85–100 tickets daily in a 24×7 support model: initial troubleshooting and root-cause identification, resolving where possible and escalating the rest to the Tier-2 Administrator.",
            },
        ],
        projects: [
            {
                id: uid(),
                name: "Cloud-native Infrastructure Engineering",
                link: "github.com/traipoap/infra · github.com/traipoap/app · github.com/traipoap/argocd-bootstrap · portfolio.traipoap.com",
                description:
                    "End-to-end cloud-native platform built and run in a personal production environment: IaaS → Kubernetes → GitOps → CI/CD → observability → multi-region DR.\nK3s HA on Proxmox, fully automated with Terraform (VM templates, HCP remote state) + Ansible (6 idempotent playbooks): super-node (HAProxy L7, NFS, S3), 3 control-plane (etcd quorum), 3 workers provisioned from scratch in under an hour; repeatable, torn down via terraform destroy.\nGitOps: Argo CD as the single source of truth, correcting drift; Istio ambient mesh + Gateway API; External Secrets Operator (AWS Secrets Manager) so credentials never live in Git.\nCI/CD: GitHub Actions, Gitleaks, SonarQube SAST gate, Trivy vulnerability scan (CRITICAL/HIGH), GHCR publish, Argo CD auto-deploy; runs Google microservices-demo (10 services) as a real multi-service workload.\nContainerized the Go/GIN API, Astro dashboard, and portfolio with multi-stage Dockerfiles — Trivy-scanned images published to GHCR, deployed via Argo CD.\nObservability: Prometheus + Grafana, logs via Otel → Loki.\nMulti-region DR: K3s as primary CloudFront origin, failing over on 4xx/5xx to a S3 static site across ap-southeast-1/7, validated with monthly failover drills.",
            },
        ],
        education: [
            {
                id: uid(),
                degree: "B.Sc. Computer Science",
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
                level: "Working proficiency",
            },
        ],
    };
}

// ── Preset: same profile, Thai wording ────────────────────────────
export function sampleDataTH(): CVData {
    return {
        name: "ไตรภพ หุ่นทอง",
        title: "DevOps Engineer",
        location: "นนทบุรี, ประเทศไทย",
        ...presetShared(),
        summary:
            "ประสบการณ์ทำงานของผม 6 ปี ส่วนใหญ่อยู่ในด้าน Cloud Infrastructure Operations และ Network Operations โดยรับผิดชอบระบบ Production เช่น การดูแล network layer ของ private cloud (VMware NSX, VCF, Cisco L2/L3, BGP) การแก้ไขปัญหาเครือข่าย การจัดการ Incident และการดูแลความเสถียรของระบบ\nในส่วนของ DevOps ผมได้รับการรับรอง CKA และ CKAD จาก Linux Foundation และได้ลงมือออกแบบและสร้าง Kubernetes Platform ใน Lab ส่วนตัว โดยใช้ Terraform, Ansible, K3s HA และ Argo CD\nผมยังได้ทดลอง Deploy Microservices Application ที่มี 10 Services ผ่าน Argo CD บน Kubernetes รวมถึงสร้าง CI/CD Pipeline ที่มี Security Scanning, Centralized Logging และ Monitoring นอกจากนี้ยังพัฒนาระบบ Disaster Recovery บน AWS\nแม้โปรเจกต์ DevOps เหล่านี้จะเป็น Personal Lab ไม่ใช่ Production ของบริษัท แต่ผมได้ลงมือออกแบบ ติดตั้ง ทดสอบ และแก้ไขปัญหาด้วยตัวเอง ทำให้มีความเข้าใจตั้งแต่ Infrastructure ไปจนถึง Application Deployment และการดูแลระบบ",
        experience: [
            {
                id: uid(),
                role: "Network Administrator (Tier-2)",
                company:
                    "บริษัท 360 Bizmate จำกัด (NT, กสท โทรคมนาคม)",
                location: "",
                start: "ม.ค. 2022",
                end: "",
                current: true,
                description:
                    "ดูแล network layer ของ private cloud แบบ day-2: VMware NSX และ VCF networking (NSX, Avi, IPsec VPN) และ Cisco L2/L3 VLAN, routing (BGP), load balancing, IPv6 พร้อม backup configuration ทุกครั้งที่เปลี่ยน\nดูแล service ฝั่งผู้ใช้บน OpenStack ผ่าน multi-tenant self-service portal (แยกตามหน่วยงานราชการ): VPC, VPN, ELB, ACL, security group, NAT, EIP\nรักษา uptime SLA 99.99% (Hybrid-Cloud) และ 99.95% (Multi-Cloud) ผ่าน network access หลากทาง (GIN, Public, Private/VPN) รองรับ 24×7\nดูแลเหตุขัดข้องระดับ Tier-2 วิเคราะห์สาเหตุที่แท้จริง และประสานทีมภายใน/หน่วยงานภายนอกให้ปิดงานได้ตาม SLA\nดูแลระบบ Zabbix และเฝ้าระวังเชิงรุก, จับปัญหาแฝงฝั่ง North-South ที่ระบบการแจ้งเตือนฝั่ง East-West มองไม่เห็น แจ้งเตือนผ่าน Telegram ช่วยลด MTTR และติดตั้ง patch ตามช่องโหว่ (CVE) ที่ประกาศออกมา\nใช้ Ansible ตรวจสอบ Power supply ของอุปกรณ์ Network switch อัตโนมัติ แทนการ manual\nพัฒนาระบบติดตาม Hardware License และ EOL ด้วย Google Apps Script โดยประมวลผล CSV ตาม schedule ตรวจ License ใกล้หมดอายุและอุปกรณ์ใกล้สิ้นสุดการ Support โดยแจ้งเตือนผ่าน Telegram\nดำเนินการเปลี่ยนแปลงระบบ (change) เช่น Load-Balancing, Routing, VLAN พร้อม Backup configuration\nแก้ไข Policy conflict IPv6 โดยปิด auto-configuration ที่เป็นค่าเริ่มต้นของ IPv6 ทำให้ firewall เป็นไปตามข้อกำหนดความปลอดภัย\nเข้าประชุมกับลูกค้าหารือการ Integrate ระบบของลูกค้ากับระบบ Load Balancer ในระบบ Cloud\nถ่ายทอดความรู้ให้ทีม Tier-1 และจัดทำรายงานประจำเดือน (operational + utilization) ส่งให้ NT",
            },
            {
                id: uid(),
                role: "NOC (Network Operation Center)",
                company:
                    "บริษัท 360 Bizmate จำกัด (NT, กสท โทรคมนาคม)",
                location: "",
                start: "ต.ค. 2020",
                end: "ธ.ค. 2021",
                current: false,
                description:
                    "เฝ้าระวังระบบ Production ขนาด 5,000+ VM ทั้ง System, Network และ Security\nดูแล ticket 85–100 ต่อวัน แบบ 24×7: ตรวจหาสาเหตุเบื้องต้น วิเคราะห์ root cause แก้ไขได้เองเมื่อทำได้ และส่งต่อให้ Tier-2 Administrator เมื่อเกินขอบเขต",
            },
        ],
        projects: [
            {
                id: uid(),
                name: "Cloud-native Infrastructure Engineering",
                link: "github.com/traipoap/infra · github.com/traipoap/app · github.com/traipoap/argocd-bootstrap · portfolio.traipoap.com",
                description:
                    "สร้างและรันแพลตฟอร์ม Cloud-native แบบ end-to-end ใน personal production environment: IaaS → Kubernetes → GitOps → CI/CD → observability → multi-region DR\nK3s HA บน Proxmox อัตโนมัติด้วย Terraform (VM templates, HCP remote state) + Ansible (6 playbooks): super-node (HAProxy L7, NFS, S3), control plane 3 โหนด (etcd quorum), worker 3 โหนด ติดตั้งจากศูนย์ในต่ำกว่า 1 ชั่วโมง สร้างซ้ำ/รื้อได้ด้วย terraform destroy\nGitOps: Argo CD เป็น source of truth ซิงก์สถานะและแก้ configuration drift อัตโนมัติ; Istio ambient mesh + Gateway API; External Secrets Operator (AWS Secrets Manager) credentials ไม่เก็บใน Git\nCI/CD: GitHub Actions Gitleaks สแกน secret, SonarQube SAST gate, Trivy สแกน vulnerability (CRITICAL/HIGH), publish GHCR แล้ว Argo CD deploy อัตโนมัติ รัน Google microservices-demo (10 services) เป็น workload จริง\nสร้าง Dockerfile แบบ multi-stage สำหรับ Go/GIN API, Astro dashboard และ portfolio — สแกน image ด้วย Trivy, publish GHCR แล้ว deploy ผ่าน Argo CD\nObservability: Prometheus + Grafana, ส่ง log ผ่าน Otel ไปยัง Loki; log-search platform ส่วนตัว (Go/GIN API + Quickwit, Astro dashboard)\nMulti-region DR: K3s เป็น origin หลักของ CloudFront เมื่อได้ 4xx/5xx failover ไปยัง Lambda (ECR) + S3 static site ใน ap-southeast-1/7 พร้อมซ้อม failover รายเดือน",
            },
        ],
        education: [
            {
                id: uid(),
                degree: "วิทยาศาสตรบัณฑิต (วิทยาการคอมพิวเตอร์)",
                school: "มหาวิทยาลัยเทคโนโลยีราชมงคลพระนคร",
                start: "ส.ค. 2014",
                end: "พ.ค. 2018",
            },
        ],
        languages: [
            { id: uid(), name: "ไทย", level: "Native" },
            {
                id: uid(),
                name: "อังกฤษ",
                level: "สื่อสารเพื่อการทำงาน",
            },
        ],
    };
}
