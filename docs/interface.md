# The interface

A model's interface is apps, screens and primitives in the language (RFC §22). A product engineer builds screens from primitives bound to queries and commands; no TypeScript is needed for that. Examples are the taxi screens in `compiler/examples/taxi/src/contexts/Ordering/` (`ui.rr` for the customer, the driver and the dispatcher, `admin.rr` for the admin app) and the apps in `compiler/examples/taxi/src/apps`.

```rr
@title("Admin") @language(en)
app(Staff, admin, support) Admin             # who signs in: an actor and roles
  Menu
    AdminOrders

@title("Order")
screen AdminOrder(orderId Order.Id)
  Card(Order.Details)                        # orderId ← the screen parameter
    Actions
      Edit(Order.Edit, label: "Edit", visible: status == searching)
```

- **Apps and access.** The listed actors and roles sign in to an app; a node whose method they cannot call is not shown. `app … auto` builds the interface from the types, and `reasonr ui eject App` turns it into source to edit.
- **Primitives.** The standard catalog (`Table`, `Card`, `Form`, `Edit`, `Confirm`, `EntityPicker`, …) is declared in `compiler/internal/std/ui.rr` and implemented here on React and Ant Design. A primitive of your own is declared in the model (`primitive`): a shared one in `src/primitives/`, a bounded context's own in its folder (`Booking.RideMap`). Its implementation goes into a catalog of the platform UI build — a design system's implementations: `<Primitive>.tsx` for a shared one, `<Context>/<Primitive>.tsx` for a context's own; `reasonr build --ui-types` (`reasonr-ui types`) gives the prop types. The `reasonr-ui` command builds the UI, tests the implementations and runs a dev server with the primitives page `/ui/_primitives`. Until an implementation exists, the automatic UI draws its place.
- **Server.** `reasonrd` serves the app API (`/app/…`: the manifest, screen descriptions, a screen's data in one request, the queries and commands of the app's places only) and the web runtime (`/ui/…`). The built-in bundle is already in the binary; a build of your own (the `@reasonr/vite` plugin) is plugged in with `ingress[].ui.dir`.
- **Sign-in.** With `--test`, in demo tenants and for those who may act as others, the runtime shows the sign-in portal of the authentication module (`@reasonr/auth-web`, the `portal` property of `App`). At `/ui/`, or in an app without a session, a person chooses:
  1. an app;
  2. an actor type;
  3. a role;
  4. a person from the list.

  The session is the one the identity provider's token would give: the identity actor (`Auth.User`) and static roles. Support acts as the person chosen (`X-Reasonr-Act-As`). Without the portal component the runtime shows a bare "sign in as" form.

  Otherwise the engine keeps the session (`ingress[].ui.auth.session`):
  - the runtime goes to `/auth/login` (an app's own sign-in screen passes a hint, such as a phone number);
  - by phone, the identity provider brings the person back (`?_phone=1`) to give the code the engine texted. The app's `SignIn` screen gets the step as `phone` (`PhoneStep`), or the runtime's plain form draws it;
  - the browser has only the engine's httpOnly cookie;
  - requests carry `X-Reasonr-Session`;
  - `/auth/me` says who is signed in;
  - sign-out goes through `/auth/logout`.

  Without that, the runtime signs in itself through OIDC (the authorization code and PKCE). `me` is the token's `sub`.

```yaml
ingress:
  - type: http
    listen: ":8080"
    ui:
      dir: ./src/ui/dist                       # without dir — the built-in bundle
      auth: { oidc: { issuer: https://idp.example.com, client_id: taxi-web, scopes: [openid, profile] } }
```

```bash
reasonrd --model examples/taxi/src --test     # then http://localhost:8080/ui/Admin
reasonr build --dump-ui examples/taxi/src     # the interface program: screens, places, types
reasonr build --ui-types examples/taxi/src    # TypeScript props for primitive implementations
reasonr graph --app Taxi examples/taxi/src    # the app's screens and navigation
```

### A platform UI build

```bash
npm install -g ./packages/vite                # reasonr-ui in PATH
cd my-platform/ui/web                         # package.json with the @reasonr/vite dependency, catalogs/
reasonr-ui types --model ../../model/src      # types/: index.ts and a file per bounded context
reasonr-ui dev --model ../../model/src        # Vite with hot reload; the API is proxied to reasonrd dev on :8080
reasonr-ui test && reasonr-ui typecheck && reasonr-ui build    # dist/ with the manifest reasonr-ui.json
```

The build's settings are in `"reasonr"` of its `package.json`:

```json
"reasonr": {
  "default": "catalogs/antd",
  "apps": { "Rider": "catalogs/theya" },
  "types": "types"
}
```

`default` is the catalog of the apps without their own (`primitives/` if not set), `apps` gives an app a catalog of its own — another design system, without the standard catalog's styles — and `types` is where `reasonr-ui types` writes the interfaces (`types/` if not set).

A UI engineer hands an implementation to product engineers tested and typed:

- **Tests.** Each `<Primitive>.tsx` of a catalog, a context's folder included, has its `<Primitive>.test.tsx`; `reasonr-ui test` fails and names the implementations without one. `@reasonr/vite/testing` gives what the runtime would pass: `testRR()` (labels for UI tests), `testCommand()` (a command's props with `submit` a mock), `testItems()` (children and parts), and `renderOnScreen(ui, testScreen({ screens, types }))` for an implementation that uses `useScreen` — the app's screens, the captions of values, navigation recorded in `env.navigated`.
- **Types.** An implementation takes the props of its primitive from `types/`: a shared one from `types/index.ts` (`CardProps<V>`), a context's own from the context's file (`RideMapProps` of `types/Booking.ts`, where the context's types keep their short names: `Trip`, so two contexts may each have a `Card`). `reasonr-ui typecheck` checks every implementation against `PrimitiveProps` of `types/index.ts`, by full name (`"Booking.RideMap"`): props it requires that the runtime does not pass, and props typed as `any` or a record of anything, are errors. A primitive bound to the model's type (`binds(Trip)`) gets that type (`data?: Trip`); a generic one (`Card<V value>`) a type variable.

`reasonrd check` warns about primitives of web apps that no implementation covers (C0016). An example is the pilot platform's `ui/web`.
