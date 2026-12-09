import { useState } from "react";
import { FormDialog } from "../components/FormDialog.jsx";
import { Icon } from "../components/Icon.jsx";
import { Pagination } from "../components/Pagination.jsx";
import { useResource } from "../components/useResource.js";
import { errorMessage, request } from "../request/identity.js";

/** @typedef {import("../request/identity.js").User} User */
/** @typedef {import("../request/identity.js").Role} Role */
/** @typedef {import("../request/identity.js").Catalogue} Catalogue */
const empty = /** @type {{data:User[],count:number}} */ ({
  data: [],
  count: 0,
});
const fa = new Intl.NumberFormat("fa-IR");
/** @type {Record<string,Parameters<typeof Icon>[0]["name"]>} */
const moduleIcons = {
  dashboard: "dashboard",
  trace: "trace",
  shipments: "shipments",
  inventory: "inventory",
  handover: "handover",
  imei: "imei",
  basket: "basket",
  assembly: "assembly",
  finalQc: "final-qc",
  stageQc: "stage-qc",
  defects: "defects",
  finished: "finished",
  distribution: "shipments",
  reports: "pdf",
  master: "inventory",
  users: "user",
  audit: "pdf",
};
/** @param {{catalogue:Catalogue,editable:boolean,creating:boolean,onCloseCreate:()=>void,onSaved:()=>void,onPreview:(user:User)=>void,describeScope:(user:User)=>string,revision:number}} props */
export function RoleEditor({
  catalogue,
  editable,
  creating,
  onCloseCreate,
  onSaved,
  revision,
  onPreview,
  describeScope,
}) {
  const [selected, setSelected] = useState("superadmin");
  const [page, setPage] = useState(0);
  const ordered = [...catalogue.roles].sort(
    (a, b) => Number(b._id === "superadmin") - Number(a._id === "superadmin"),
  );
  const role = ordered.find((item) => item._id === selected) ?? ordered[0];
  const members = useResource(
    role
      ? "/users?" +
          new URLSearchParams({ roleId: role._id, page: String(page) })
      : null,
    empty,
    revision,
  );
  return (
    <div className="users-role-layout">
      <nav className="panel users-role-list" aria-label="نقش‌ها">
        {ordered.map((item) => (
          <button
            type="button"
            key={item._id}
            aria-pressed={item._id === role?._id}
            onClick={() => {
              setSelected(item._id);
              setPage(0);
            }}
          >
            <span className="users-role-icon">
              <Icon name="user" size={15} />
            </span>
            <span>
              <strong>{item.name}</strong>
              <small>
                {fa.format(catalogue.userCounts?.[item._id] ?? 0)} کاربر ·{" "}
                {fa.format(
                  item.permissions.filter((permission) =>
                    permission.endsWith(":view"),
                  ).length,
                )}{" "}
                ماژول
              </small>
            </span>
          </button>
        ))}
      </nav>
      <div className="users-stack">
        {role && (
          <PermissionForm
            key={role._id + JSON.stringify(role.permissions)}
            role={role}
            catalogue={catalogue}
            editable={editable && role._id !== "superadmin"}
            onSaved={onSaved}
          />
        )}
        {role && (
          <section className="panel users-card">
            <header>
              <h2>کاربران این نقش</h2>
            </header>
            {members.error && (
              <p className="users-empty" role="alert">
                {members.error}
              </p>
            )}
            {members.loading ? (
              <p className="users-empty" role="status">
                در حال دریافت کاربران…
              </p>
            ) : members.data.count ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>نام</th>
                      <th>نام کاربری</th>
                      <th>محدودیت</th>
                      <th aria-label="عملیات" />
                    </tr>
                  </thead>
                  <tbody>
                    {members.data.data.map((user) => (
                      <tr key={user.id}>
                        <td>{user.name}</td>
                        <td>
                          <bdi>{user.username}</bdi>
                        </td>
                        <td>{describeScope(user)}</td>
                        <td>
                          <button
                            className="users-button small"
                            onClick={() => onPreview(user)}
                          >
                            مشاهدهٔ دسترسی
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="users-empty">کاربری برای این نقش ثبت نشده است.</p>
            )}
            {members.data.count > 12 && (
              <Pagination
                page={page}
                count={members.data.count}
                onPage={setPage}
              />
            )}
          </section>
        )}
      </div>
      {editable && creating && (
        <PermissionForm
          catalogue={catalogue}
          editable
          onClose={onCloseCreate}
          onSaved={(id) => {
            setSelected(id);
            setPage(0);
            onCloseCreate();
            onSaved();
          }}
        />
      )}
    </div>
  );
}

/** @param {{role?:Role,catalogue:Catalogue,editable:boolean,onSaved:(id:string)=>void,onClose?:()=>void}} props */
function PermissionForm({ role, catalogue, editable, onSaved, onClose }) {
  const [permissions, setPermissions] = useState(
    () => new Set(role?.permissions ?? []),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const changed =
    !role ||
    role.permissions.length !== permissions.size ||
    role.permissions.some((key) => !permissions.has(key));
  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  async function save(event) {
    event.preventDefault();
    if (!editable || busy || !changed) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      /** @type {Role} */
      const saved = await request(role ? "/roles/" + role._id : "/roles", {
        method: role ? "PATCH" : "POST",
        body: {
          permissions: [...permissions],
          ...(role
            ? { previousPermissions: role.permissions }
            : { name: form.get("name"), description: form.get("description") }),
        },
      });
      onSaved(saved._id);
    } catch (issue) {
      setError(errorMessage(issue));
    } finally {
      setBusy(false);
    }
  }
  const form = (
    <form className="users-permission-form" onSubmit={save}>
      {!role && (
        <div className="users-form-grid">
          <label>
            نام نقش
            <input name="name" required maxLength={100} />
          </label>
          <label>
            شرح
            <input name="description" maxLength={300} />
          </label>
        </div>
      )}
      {role && !editable && (
        <p className="users-empty users-muted">
          {role._id === "superadmin"
            ? "دسترسی این نقش قابل ویرایش نیست."
            : "فقط مشاهده"}
        </p>
      )}
      <div className="table-scroll">
        <table className="users-permission-table">
          <thead>
            <tr>
              <th>ماژول</th>
              {Object.entries(catalogue.actions).map(([id, label]) => (
                <th key={id}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.entries(catalogue.modules).map(
              ([moduleId, moduleTitle]) => (
                <tr key={moduleId}>
                  <th scope="row">
                    <Icon name={moduleIcons[moduleId] ?? "user"} size={15} />
                    {moduleTitle}
                  </th>
                  {Object.entries(catalogue.actions).map(
                    ([actionId, actionTitle]) => {
                      const key = moduleId + ":" + actionId;
                      const checked = permissions.has(key);
                      return (
                        <td key={key}>
                          <button
                            className="users-permission"
                            type="button"
                            aria-pressed={checked}
                            aria-label={moduleTitle + "، " + actionTitle}
                            disabled={!editable || busy}
                            onClick={() =>
                              setPermissions((current) => {
                                const next = new Set(current);
                                if (next.has(key)) next.delete(key);
                                else next.add(key);
                                return next;
                              })
                            }
                          >
                            {checked ? "✓" : "—"}
                          </button>
                        </td>
                      );
                    },
                  )}
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
      {error && (
        <p className="users-error" role="alert">
          {error}
        </p>
      )}
      {editable && (
        <div className="users-dialog-actions">
          {onClose && (
            <button
              type="button"
              className="users-button"
              disabled={busy}
              onClick={onClose}
            >
              انصراف
            </button>
          )}
          <button className="users-button primary" disabled={busy || !changed}>
            {role ? "ذخیرهٔ مجوزها" : "ذخیره"}
          </button>
        </div>
      )}
    </form>
  );
  return onClose ? (
    <FormDialog
      title="تعریف نقش جدید"
      className="users-dialog users-dialog-wide"
      busy={busy}
      onClose={onClose}
    >
      {form}
    </FormDialog>
  ) : (
    <section className="panel users-card users-matrix">
      <header>
        <h2>ماتریس دسترسی · {role?.name}</h2>
        {role?.description && <p>{role.description}</p>}
      </header>
      {form}
    </section>
  );
}
