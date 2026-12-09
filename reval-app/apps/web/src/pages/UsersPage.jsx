import "./UsersPage.css";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FormDialog } from "../components/FormDialog.jsx";
import { Icon } from "../components/Icon.jsx";
import { openReportPrintPreview } from "../components/PrintPreview.jsx";
import { Pagination } from "../components/Pagination.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage, request } from "../request/identity.js";
import { RoleEditor } from "./RoleEditor.jsx";
import { UserEditor } from "./UserEditor.jsx";

/** @typedef {import("../request/identity.js").User} User */
/** @typedef {import("../request/identity.js").Catalogue} Catalogue */
const empty = /** @type {{data:User[],count:number}} */ ({
  data: [],
  count: 0,
});
const noRoles = /** @type {Catalogue} */ ({
  roles: [],
  modules: {},
  actions: {},
});
const noLineFilters =
  /** @type {{all:number,shared:number,lines:{id:string,name:string,count:number}[],scopeLabels:Record<string,{name:string,code:string,kind:string}>}} */ ({
    all: 0,
    shared: 0,
    lines: [],
    scopeLabels: {},
  });
const fa = new Intl.NumberFormat("fa-IR");
const scopeTitles = {
  branchId: "شعبه",
  warehouseId: "انبار",
  lineId: "خط",
  stationId: "ایستگاه",
};

/** @param {{profile:import("../request/identity.js").Profile}} props */
export function UsersPage({ profile }) {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "roles" ? "roles" : "users";
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [line, setLine] = useState("");
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState(
    /** @type {User|null|undefined} */ (undefined),
  );
  const [preview, setPreview] = useState(/** @type {User|null} */ (null));
  const [newRole, setNewRole] = useState(false);
  const [error, setError] = useState("");
  const [printing, setPrinting] = useState(false);
  const query = new URLSearchParams({
    page: String(page),
    q: search,
    ...(line ? { line } : {}),
  });
  const catalogue = useResource("/roles", noRoles, revision);
  const users = useResource(
    tab === "users" ? "/users?" + query : null,
    empty,
    revision,
  );
  const filters = useResource(
    "/users/line-filters?names=true",
    noLineFilters,
    revision,
  );
  const administrator = profile.roleId === "superadmin";
  const manage = profile.permissions.includes("users:users");
  const roles = catalogue.data.roles;
  const assignable = roles.filter(
    (role) =>
      role._id !== "superadmin" &&
      (administrator || !role.permissions.includes("users:users")),
  );
  const refresh = () => setRevision((value) => value + 1);
  /** @param {User} user */
  const roleName = (user) =>
    roles.find((role) => role._id === user.roleId)?.name ?? user.roleId;
  /** @param {User} user */
  function userLines(user) {
    const ids = [
      ...new Set(
        user.scopes.flatMap((scope) => (scope.lineId ? [scope.lineId] : [])),
      ),
    ];
    return (
      ids
        .map((id) => filters.data.scopeLabels[id]?.name ?? "خط بایگانی")
        .join("، ") || "همه"
    );
  }
  /** @param {User} user */
  function scopes(user) {
    if (user.organizationWide) return "همه";
    return (
      user.scopes
        .map((scope) =>
          Object.entries(scope)
            .map(
              ([key, id]) =>
                filters.data.scopeLabels[id]?.name ??
                scopeTitles[/** @type {keyof typeof scopeTitles} */ (key)] ??
                "محدوده",
            )
            .join(" · "),
        )
        .filter(Boolean)
        .join("، ") || "—"
    );
  }
  async function printUsers() {
    setPrinting(true);
    setError("");
    try {
      const exportQuery = new URLSearchParams(query);
      exportQuery.delete("page");
      exportQuery.set("all", "true");
      /** @type {{data:User[],count:number}} */
      const result = await request("/users/export?" + exportQuery);
      openReportPrintPreview({
        title: "فهرست کاربران و نقش‌ها",
        context: [
          line === "shared"
            ? "واحدهای مشترک"
            : line
              ? (filters.data.scopeLabels[line]?.name ?? "خط تولید")
              : "همه کاربران",
          ...(search ? [search] : []),
        ],
        headers: [
          "نام",
          "نام کاربری",
          "نقش",
          "واحد",
          "خط تولید",
          "محدودیت دسترسی",
          "وضعیت",
        ],
        rows: result.data.map((user) => [
          user.name,
          user.username,
          roleName(user),
          user.unit || "—",
          userLines(user),
          scopes(user),
          user.active ? "فعال" : "غیرفعال",
        ]),
      });
    } catch (issue) {
      setError(errorMessage(issue));
    } finally {
      setPrinting(false);
    }
  }
  const problem = catalogue.error || filters.error || users.error || error;
  const role = preview && roles.find((item) => item._id === preview.roleId);
  return (
    <div className="users-screen">
      <header className="page-header">
        <h1>کاربران، نقش‌ها و سطح دسترسی</h1>
        <div className="toolbar">
          {tab === "users" && profile.permissions.includes("users:pdf") && (
            <button
              className="users-button small"
              disabled={
                printing ||
                users.loading ||
                filters.loading ||
                catalogue.loading ||
                Boolean(problem)
              }
              onClick={() => void printUsers()}
            >
              <Icon name="pdf" size={15} /> PDF
            </button>
          )}
          {tab === "users" && manage && (
            <button
              className="users-button primary"
              disabled={!assignable.length}
              onClick={() => setEditor(null)}
            >
              + کاربر جدید
            </button>
          )}
          {tab === "roles" && administrator && manage && (
            <button
              className="users-button primary"
              onClick={() => setNewRole(true)}
            >
              + نقش جدید
            </button>
          )}
        </div>
      </header>
      <nav className="users-tabs" aria-label="کاربران و دسترسی">
        <button
          aria-pressed={tab === "users"}
          onClick={() => {
            setParams({});
            setError("");
          }}
        >
          کاربران <span>{fa.format(filters.data.all)}</span>
        </button>
        <button
          aria-pressed={tab === "roles"}
          onClick={() => {
            setParams({ tab: "roles" });
            setError("");
          }}
        >
          نقش‌ها و ماتریس دسترسی <span>{fa.format(roles.length)}</span>
        </button>
      </nav>
      {problem && (
        <p className="users-error" role="alert">
          {problem}
        </p>
      )}
      {tab === "users" ? (
        <section className="panel users-card">
          <div className="users-filter-bar">
            <div className="users-segments" role="group" aria-label="خط تولید">
              {[
                { id: "", name: "همه", count: filters.data.all },
                { id: "shared", name: "واحدهای مشترک", count: undefined },
                ...filters.data.lines,
              ].map((row) => (
                <button
                  key={row.id}
                  type="button"
                  aria-pressed={line === row.id}
                  onClick={() => {
                    setLine(row.id);
                    setPage(0);
                  }}
                >
                  {row.name}
                  {row.count !== undefined
                    ? " (" + fa.format(row.count) + ")"
                    : ""}
                </button>
              ))}
            </div>
            <input
              aria-label="جست‌وجوی کاربر"
              placeholder="جست‌وجوی کاربر"
              maxLength={100}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
            />
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "کاربر",
                    "نقش",
                    "واحد",
                    "خط تولید",
                    "محدودیت دسترسی",
                    "وضعیت",
                  ].map((item) => (
                    <th key={item}>{item}</th>
                  ))}
                  <th aria-label="عملیات" />
                </tr>
              </thead>
              <tbody>
                {users.data.data.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <div className="users-person">
                        <span className="avatar" aria-hidden="true">
                          {user.name
                            .split(/\s+/)
                            .slice(0, 2)
                            .map((name) => name[0])
                            .join("‌")}
                        </span>
                        <span>
                          <strong>{user.name}</strong>
                          {user.id === profile.id && (
                            <span className="users-you">شما</span>
                          )}
                          <small>
                            <bdi>{user.username}</bdi>
                          </small>
                        </span>
                      </div>
                    </td>
                    <td>{roleName(user)}</td>
                    <td>{user.unit || "—"}</td>
                    <td className="users-muted">{userLines(user)}</td>
                    <td className="users-muted">{scopes(user)}</td>
                    <td>
                      <span
                        className={
                          "users-status " + (user.active ? "active" : "")
                        }
                      >
                        {user.active ? "فعال" : "غیرفعال"}
                      </span>
                    </td>
                    <td>
                      <div className="users-row-actions">
                        <button
                          type="button"
                          className="users-eye"
                          aria-label={"مشاهدهٔ دسترسی " + user.name}
                          onClick={() => setPreview(user)}
                        >
                          <Icon name="eye" size={15} />
                        </button>
                        {manage &&
                          user.id !== profile.id &&
                          assignable.some(
                            (item) => item._id === user.roleId,
                          ) && (
                            <button
                              className="users-button small"
                              onClick={() => setEditor(user)}
                            >
                              <Icon name="edit" size={15} /> ویرایش
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {users.loading ? (
            <p className="users-empty" role="status">
              در حال دریافت…
            </p>
          ) : (
            !users.data.count && <p className="users-empty">کاربری پیدا نشد.</p>
          )}
          {users.data.count > 12 && (
            <Pagination page={page} count={users.data.count} onPage={setPage} />
          )}
        </section>
      ) : catalogue.loading && !roles.length ? (
        <p role="status">در حال دریافت نقش‌ها…</p>
      ) : (
        <RoleEditor
          catalogue={catalogue.data}
          editable={administrator && manage}
          creating={newRole}
          onCloseCreate={() => setNewRole(false)}
          onSaved={refresh}
          revision={revision}
          onPreview={setPreview}
          describeScope={scopes}
        />
      )}
      {editor !== undefined && (
        <UserEditor
          user={editor}
          roles={assignable}
          onClose={() => setEditor(undefined)}
          onDone={() => {
            setEditor(undefined);
            refresh();
          }}
        />
      )}
      {preview && (
        <FormDialog
          title={"دسترسی‌های " + preview.name}
          className="users-dialog users-dialog-wide"
          onClose={() => setPreview(null)}
        >
          <div className="users-preview">
            <dl>
              <div>
                <dt>نام کاربری</dt>
                <dd>
                  <bdi>{preview.username}</bdi>
                </dd>
              </div>
              <div>
                <dt>نقش</dt>
                <dd>{roleName(preview)}</dd>
              </div>
              <div>
                <dt>خط تولید</dt>
                <dd>{userLines(preview)}</dd>
              </div>
              <div>
                <dt>محدودیت دسترسی</dt>
                <dd>{scopes(preview)}</dd>
              </div>
              <div>
                <dt>وضعیت</dt>
                <dd>{preview.active ? "فعال" : "غیرفعال"}</dd>
              </div>
            </dl>
            {preview.active && role && (
              <ul>
                {Object.entries(catalogue.data.modules).flatMap(
                  ([key, label]) => {
                    const actions = Object.entries(
                      catalogue.data.actions,
                    ).filter(([id]) =>
                      role.permissions.includes(key + ":" + id),
                    );
                    return actions.length
                      ? [
                          <li key={key}>
                            <strong>{label}</strong> ·{" "}
                            {actions.map(([, title]) => title).join("، ")}
                          </li>,
                        ]
                      : [];
                  },
                )}
              </ul>
            )}
            <div className="users-dialog-actions">
              <button className="users-button" onClick={() => setPreview(null)}>
                بستن
              </button>
            </div>
          </div>
        </FormDialog>
      )}
    </div>
  );
}
