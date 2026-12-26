import { ProjectDecisionsPage } from "./workspace/ProjectDecisionsPage";
import { projectDecisionsLocation } from "./workspace/project-decisions-api";
import { RepositoryPage } from "./workspace/RepositoryPage";
import { ProjectTicketsPage } from "./workspace/ProjectTicketsPage";
import { projectTicketsLocation } from "./workspace/project-tickets-api";
import { MyTicketsPage } from "./workspace/MyTicketsPage";
import { myTicketsLocation } from "./workspace/my-tickets-api";
import { repositoryLocation } from "./workspace/repository-ci-runs-api";
import { CIRunPage } from "./nexus-view/CIRunPage";
import { ciRunLocation, ciRunPagePath } from "./nexus-view/ci-run-api";
import { WorkbenchShell } from "./WorkbenchShell";
import { ComponentPage } from "./workspace/ComponentPage";
import { StagingEnvironmentPage } from "./workspace/DeliveryConfigurationPanel";
import { environmentLocation } from "./workspace/delivery-configuration-api";
import { componentLocation } from "./collaboration/ticket-component-api";
import { DocumentList } from "./document/DocumentList";
import { documentLocation } from "./document/api";
import { AppHeader } from "./AppHeader";
import { SetupGate } from "./auth/SetupGate";
import { browserSetupClient, type SetupClient } from "./auth/setup-api";
import { WorkspaceHome } from "./workspace/WorkspaceHome";
import { InitiativeListPage } from "./initiative/InitiativeListPage";
import { InitiativePage } from "./initiative/InitiativePage";
import { initiativeLocation } from "./initiative/api";
import { browserDiscoveryClient, type DiscoveryClient } from "./workspace/api";
import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { IdentityLogin } from "./auth/IdentityLogin";
import { IdentityPanel } from "./auth/IdentityPanel";
import {
  browserIdentityClient,
  type IdentityClient,
} from "./auth/identity-api";
import { NexusView } from "./nexus-view/NexusView";
import {
  AuthRequestError,
  browserAuthClient,
  type AuthClient,
  type LoginCredentials,
  type SessionContext,
} from "./auth/api";
import {
  browserChannelMessageClient,
  channelLocation,
  type ChannelMessageClient,
} from "./channel/api";
import {
  browserChannelRealtimeClient,
  type ChannelRealtimeClient,
} from "./channel/realtime";
import {
  browserCollaborationClient,
  collaborationLocation,
  type CollaborationClient,
  type CollaborationEntityType,
} from "./collaboration/api";
import {
  DeploymentNexusViewLoadError,
  deploymentNexusViewLocation,
  loadDeploymentNexusViewData,
  type DeploymentNexusViewLoader,
} from "./nexus-view/api";
import {
  failedDeploymentNexusViewFixture,
  succeededDeploymentNexusViewFixture,
} from "./nexus-view/fixture";
import type { NexusViewState } from "./nexus-view/model";

const ChannelPage = lazy(() =>
  import("./channel/ChannelPage").then(({ ChannelPage }) => ({
    default: ChannelPage,
  })),
);
const CollaborationPage = lazy(() =>
  import("./collaboration/CollaborationPage").then(({ CollaborationPage }) => ({
    default: CollaborationPage,
  })),
);
const DocumentPage = lazy(() =>
  import("./document/DocumentPage").then(({ DocumentPage }) => ({
    default: DocumentPage,
  })),
);

type PrototypeMode = "succeeded" | "failed" | "loading" | "error";

type AppRoute =
  | { kind: "home" }
  | { kind: "account" }
  | {
      kind: "document";
      workspaceID: string;
      documentID: string | null;
      projectID: string | null;
    }
  | { kind: "repository"; workspaceID: string; repositoryID: string }
  | { kind: "project-decisions"; workspaceID: string; projectID: string }
  | { kind: "project-tickets"; workspaceID: string; projectID: string }
  | { kind: "my-tickets"; workspaceID: string }
  | { kind: "component"; workspaceID: string; componentID: string }
  | { kind: "environment"; workspaceID: string; environmentID: string }
  | { kind: "initiatives"; workspaceID: string }
  | { kind: "initiative"; workspaceID: string; initiativeID: string }
  | { kind: "prototype" }
  | { kind: "ci-run"; workspaceID: string; ciRunID: string }
  | { kind: "deployment"; workspaceID: string; deploymentID: string }
  | { kind: "channel"; workspaceID: string; channelID: string }
  | {
      kind: "collaboration";
      workspaceID: string;
      entityType: CollaborationEntityType;
      entityID: string;
    }
  | { kind: "not-found" };

type AuthenticationState =
  | { status: "loading" }
  | { status: "failed"; message: string }
  | { status: "signed-out" }
  | { status: "signed-in"; session: SessionContext };

const prototypeStates: Record<PrototypeMode, NexusViewState> = {
  succeeded: { status: "ready", data: succeededDeploymentNexusViewFixture },
  failed: { status: "ready", data: failedDeploymentNexusViewFixture },
  loading: { status: "loading" },
  error: {
    status: "error",
    message:
      "服务没有返回可用的 Nexus View。请稍后重试；已载入的页面不会被当作成功。",
  },
};

const prototypeModes: readonly { id: PrototypeMode; label: string }[] = [
  { id: "succeeded", label: "成功" },
  { id: "failed", label: "失败" },
  { id: "loading", label: "加载" },
  { id: "error", label: "错误" },
];

interface AppProps {
  pathname?: string;
  authClient?: AuthClient;
  setupClient?: SetupClient;
  identityClient?: IdentityClient;
  discoveryClient?: DiscoveryClient;
  channelClient?: ChannelMessageClient;
  channelRealtimeClient?: ChannelRealtimeClient;
  collaborationClient?: CollaborationClient;
  loadDeployment?: DeploymentNexusViewLoader;
  navigate?: (path: string) => void;
}

export function App({
  pathname = window.location.pathname,
  authClient = browserAuthClient,
  setupClient = browserSetupClient,
  identityClient = browserIdentityClient,
  discoveryClient = browserDiscoveryClient,
  channelClient = browserChannelMessageClient,
  channelRealtimeClient = browserChannelRealtimeClient,
  collaborationClient = browserCollaborationClient,
  loadDeployment = loadDeploymentNexusViewData,
  navigate = (path) => window.location.assign(path),
}: AppProps) {
  const route = appRoute(pathname);
  if (route.kind === "prototype") {
    return <PrototypeApp />;
  }
  return (
    <AuthenticatedApp
      route={route}
      setupClient={setupClient}
      authClient={authClient}
      discoveryClient={discoveryClient}
      identityClient={identityClient}
      channelClient={channelClient}
      channelRealtimeClient={channelRealtimeClient}
      collaborationClient={collaborationClient}
      loadDeployment={loadDeployment}
      navigate={navigate}
    />
  );
}

function appRoute(pathname: string): AppRoute {
  if (pathname === "/" || pathname === "") {
    return { kind: "home" };
  }
  if (pathname === "/account") return { kind: "account" };
  if (pathname === "/prototype/nexus-view") {
    return { kind: "prototype" };
  }
  const initiative = initiativeLocation(pathname);
  if (initiative) {
    return initiative.initiativeID
      ? {
          kind: "initiative",
          workspaceID: initiative.workspaceID,
          initiativeID: initiative.initiativeID,
        }
      : { kind: "initiatives", workspaceID: initiative.workspaceID };
  }
  const repository = repositoryLocation(pathname);
  const projectTickets = projectTicketsLocation(pathname);
  const projectDecisions = projectDecisionsLocation(pathname);
  const myTickets = myTicketsLocation(pathname);
  if (myTickets) return { kind: "my-tickets", ...myTickets };
  if (projectDecisions)
    return { kind: "project-decisions", ...projectDecisions };
  if (projectTickets) return { kind: "project-tickets", ...projectTickets };
  if (repository) return { kind: "repository", ...repository };
  const component = componentLocation(pathname);
  if (component) return { kind: "component", ...component };
  const environment = environmentLocation(pathname);
  if (environment) return { kind: "environment", ...environment };
  const doc = documentLocation(pathname);
  if (doc) return { kind: "document", ...doc };
  const ciRun = ciRunLocation(pathname);
  if (ciRun) return { kind: "ci-run", ...ciRun };
  const deployment = deploymentNexusViewLocation(pathname);
  if (deployment !== null) {
    return { kind: "deployment", ...deployment };
  }
  const channel = channelLocation(pathname);
  if (channel !== null) {
    return { kind: "channel", ...channel };
  }
  const collaboration = collaborationLocation(pathname);
  return collaboration === null
    ? { kind: "not-found" }
    : { kind: "collaboration", ...collaboration };
}

function AuthenticatedApp({
  route,
  setupClient,
  authClient,
  identityClient,
  discoveryClient,
  channelClient,
  channelRealtimeClient,
  collaborationClient,
  loadDeployment,
  navigate,
}: {
  route: Exclude<AppRoute, { kind: "prototype" }>;
  setupClient: SetupClient;
  authClient: AuthClient;
  identityClient: IdentityClient;
  discoveryClient: DiscoveryClient;
  channelClient: ChannelMessageClient;
  channelRealtimeClient: ChannelRealtimeClient;
  collaborationClient: CollaborationClient;
  loadDeployment: DeploymentNexusViewLoader;
  navigate: (path: string) => void;
}) {
  const [bootstrapKey, setBootstrapKey] = useState(0);
  const [authentication, setAuthentication] = useState<AuthenticationState>({
    status: "loading",
  });

  useEffect(() => {
    const controller = new AbortController();
    void authClient.resolveSession(controller.signal).then(
      (session) => {
        if (!controller.signal.aborted) {
          setAuthentication({ status: "signed-in", session });
        }
      },
      (error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        if (error instanceof AuthRequestError && error.status === 401) {
          setAuthentication({ status: "signed-out" });
          return;
        }
        setAuthentication({
          status: "failed",
          message: authErrorMessage(error),
        });
      },
    );
    return () => controller.abort();
  }, [authClient, bootstrapKey]);

  const requireLogin = useCallback(() => {
    setAuthentication({ status: "signed-out" });
  }, []);

  const acceptSession = useCallback((session: SessionContext) => {
    setAuthentication({ status: "signed-in", session });
  }, []);

  if (authentication.status === "loading") {
    return (
      <ShellState
        title="正在确认登录状态"
        message="正在安全读取当前 Session。"
      />
    );
  }
  if (authentication.status === "failed") {
    return (
      <ShellState
        title="无法确认登录状态"
        message={authentication.message}
        actionLabel="重新检查"
        onAction={() => {
          setAuthentication({ status: "loading" });
          setBootstrapKey((key) => key + 1);
        }}
      />
    );
  }
  if (authentication.status === "signed-out") {
    return (
      <SetupGate client={setupClient}>
        <LoginView
          identityClient={identityClient}
          navigate={navigate}
          onSession={(session) =>
            setAuthentication({ status: "signed-in", session })
          }
          onLogin={async (credentials, signal) => {
            const session = await authClient.login(credentials, signal);
            setAuthentication({ status: "signed-in", session });
          }}
        />
      </SetupGate>
    );
  }
  return (
    <SignedInShell
      key={authentication.session.user.id}
      route={route}
      session={authentication.session}
      authClient={authClient}
      discoveryClient={discoveryClient}
      identityClient={identityClient}
      channelClient={channelClient}
      channelRealtimeClient={channelRealtimeClient}
      collaborationClient={collaborationClient}
      loadDeployment={loadDeployment}
      navigate={navigate}
      onSignedOut={requireLogin}
      onSession={acceptSession}
    />
  );
}

function LoginView({
  onLogin,
  identityClient,
  navigate,
  onSession,
}: {
  identityClient: IdentityClient;
  navigate: (url: string) => void;
  onSession: (session: SessionContext) => void;
  onLogin: (
    credentials: LoginCredentials,
    signal?: AbortSignal,
  ) => Promise<void>;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await onLogin({ email, password });
      setPassword("");
    } catch (submitError) {
      setError(authErrorMessage(submitError));
      setSubmitting(false);
    }
  };

  return (
    <div className="app-shell">
      <AppHeader note="团队协作与研发上下文" brandHref="/" />
      <main className="auth-layout">
        <section className="auth-card" aria-labelledby="login-title">
          <p className="section-kicker">欢迎回来</p>
          <h1 id="login-title">登录 RadishNexus</h1>
          <p className="auth-card__intro">
            使用邮箱登录，继续团队中的讨论与工作。
          </p>
          <form className="auth-form" onSubmit={(event) => void submit(event)}>
            <label>
              <span>邮箱</span>
              <input
                type="email"
                autoComplete="username"
                autoFocus
                disabled={submitting}
                onChange={(event) => setEmail(event.target.value)}
                required
                value={email}
              />
            </label>
            <label>
              <span>密码</span>
              <input
                autoComplete="current-password"
                disabled={submitting}
                onChange={(event) => setPassword(event.target.value)}
                required
                type="password"
                value={password}
              />
            </label>
            {error === null ? null : (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button
              className="primary-button auth-submit"
              disabled={submitting}
              type="submit"
            >
              {submitting ? "正在登录…" : "登录"}
            </button>
          </form>
          <IdentityLogin
            client={identityClient}
            navigate={navigate}
            onSession={onSession}
          />
        </section>
      </main>
      <AppFooter label="RadishNexus" />
    </div>
  );
}

function SignedInShell({
  route,
  session,
  authClient,
  identityClient,
  discoveryClient,
  channelClient,
  channelRealtimeClient,
  collaborationClient,
  loadDeployment,
  navigate,
  onSignedOut,
  onSession,
}: {
  route: Exclude<AppRoute, { kind: "prototype" }>;
  session: SessionContext;
  authClient: AuthClient;
  identityClient: IdentityClient;
  discoveryClient: DiscoveryClient;
  channelClient: ChannelMessageClient;
  channelRealtimeClient: ChannelRealtimeClient;
  collaborationClient: CollaborationClient;
  loadDeployment: DeploymentNexusViewLoader;
  navigate: (path: string) => void;
  onSignedOut: () => void;
  onSession: (session: SessionContext) => void;
}) {
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const sessionRefresh = useRef({ generation: 0, active: true });
  const acceptUpdatedSession = useCallback(
    (next: SessionContext) => {
      sessionRefresh.current.generation++;
      onSession(next);
    },
    [onSession],
  );
  const probeSession = useCallback(
    async (signal?: AbortSignal, mode?: "require-current") => {
      const generation = ++sessionRefresh.current.generation;
      const isCurrent = () =>
        sessionRefresh.current.active &&
        !signal?.aborted &&
        generation === sessionRefresh.current.generation;
      try {
        const next = await authClient.resolveSession(signal);
        if (isCurrent()) return onSession(next);
      } catch (error) {
        if (isCurrent()) throw error;
      }
      // A discarded response cannot authorize reopening a denied workspace.
      if (mode === "require-current")
        throw new Error("本次工作区权限核对已失效。");
    },
    [authClient, onSession],
  );
  const refreshSession = useCallback(
    (mode?: "require-current") => probeSession(undefined, mode),
    [probeSession],
  );
  useEffect(() => {
    const state = sessionRefresh.current;
    state.active = true;
    const refresh = () => {
      void refreshSession().catch((error: unknown) => {
        if (error instanceof AuthRequestError && error.status === 401)
          onSignedOut();
      });
    };
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", visible);
    return () => {
      state.active = false;
      state.generation++;
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refreshSession, onSignedOut]);
  useEffect(() => {
    const unavailable = (event: Event) => {
      if (!(event instanceof CustomEvent) || typeof event.detail !== "string")
        return;
      acceptUpdatedSession({
        ...session,
        workspaces: session.workspaces.map((w) =>
          w.id === event.detail ? { ...w, requiresAuthentication: true } : w,
        ),
      });
    };
    window.addEventListener(
      "radishnexus-workspace-authentication",
      unavailable,
    );
    return () =>
      window.removeEventListener(
        "radishnexus-workspace-authentication",
        unavailable,
      );
  }, [session, acceptUpdatedSession]);
  const currentWorkspace =
    "workspaceID" in route
      ? session.workspaces.find(
          (workspace) => workspace.id === route.workspaceID,
        )
      : undefined;

  const logout = async () => {
    if (
      !window.dispatchEvent(
        new Event("radishnexus-before-discard", { cancelable: true }),
      )
    )
      return;
    setLoggingOut(true);
    setLogoutError(null);
    try {
      await authClient.logout();
      onSignedOut();
    } catch (error) {
      if (error instanceof AuthRequestError && error.status === 401) {
        onSignedOut();
        return;
      }
      setLogoutError(authErrorMessage(error));
      setLoggingOut(false);
    }
  };

  return (
    <WorkbenchShell
      workspaceName={currentWorkspace?.name}
      userName={session.user.displayName}
      accountActive={route.kind === "account"}
      loggingOut={loggingOut}
      logoutError={logoutError}
      onLogout={() => void logout()}
    >
      {route.kind === "account" ? (
        <IdentityPanel
          key={session.workspaces
            .map((w) => `${w.id}:${w.role}:${w.requiresAuthentication}`)
            .join(";")}
          client={identityClient}
          authClient={authClient}
          session={session}
          navigate={navigate}
          onSignedOut={onSignedOut}
          onSession={acceptUpdatedSession}
        />
      ) : route.kind === "home" ? (
        <WorkspaceHome
          onSessionRefresh={refreshSession}
          session={session}
          navigate={navigate}
          client={discoveryClient}
          onSessionExpired={onSignedOut}
        />
      ) : "workspaceID" in route &&
        (!currentWorkspace || currentWorkspace.requiresAuthentication) ? (
        <main className="workspace-home">
          <h1>
            {currentWorkspace?.requiresAuthentication
              ? "此工作区需要重新认证"
              : "当前无法进入此工作区"}
          </h1>
          <p>本工作区内容已清空。其他工作区仍可继续使用。</p>
          <button type="button" onClick={() => navigate("/account")}>
            账户与重新认证
          </button>
          <button type="button" onClick={() => navigate("/")}>
            返回工作区选择
          </button>
        </main>
      ) : route.kind === "project-decisions" ? (
        <ProjectDecisionsPage
          key={`${route.workspaceID}/${route.projectID}`}
          workspaceID={route.workspaceID}
          projectID={route.projectID}
          onSessionExpired={onSignedOut}
        />
      ) : route.kind === "my-tickets" ? (
        <MyTicketsPage
          key={`${session.user.id}/${route.workspaceID}`}
          workspaceID={route.workspaceID}
          onSessionExpired={onSignedOut}
        />
      ) : route.kind === "project-tickets" ? (
        <ProjectTicketsPage
          key={session.user.id}
          workspaceID={route.workspaceID}
          projectID={route.projectID}
          onSessionExpired={onSignedOut}
        />
      ) : route.kind === "initiatives" ? (
        <InitiativeListPage
          key={route.workspaceID}
          workspaceID={route.workspaceID}
          isOwner={currentWorkspace?.role === "owner"}
          onSessionExpired={onSignedOut}
        />
      ) : route.kind === "initiative" ? (
        <InitiativePage
          key={`${route.workspaceID}/${route.initiativeID}`}
          workspaceID={route.workspaceID}
          initiativeID={route.initiativeID}
          onSessionExpired={onSignedOut}
        />
      ) : route.kind === "repository" ? (
        <RepositoryPage
          key={`${route.workspaceID}/${route.repositoryID}`}
          workspaceID={route.workspaceID}
          repositoryID={route.repositoryID}
          workspaceName={currentWorkspace?.name ?? route.workspaceID}
          isOwner={currentWorkspace?.role === "owner"}
          onSessionExpired={onSignedOut}
        />
      ) : route.kind === "environment" ? (
        <StagingEnvironmentPage
          key={`${session.user.id}/${route.workspaceID}/${route.environmentID}`}
          workspaceID={route.workspaceID}
          workspaceName={currentWorkspace?.name ?? route.workspaceID}
          environmentID={route.environmentID}
          isOwner={currentWorkspace?.role === "owner"}
          userID={session.user.id}
          onSessionExpired={onSignedOut}
        />
      ) : route.kind === "component" ? (
        <ComponentPage
          key={`${route.workspaceID}/${route.componentID}`}
          workspaceID={route.workspaceID}
          componentID={route.componentID}
          workspaceName={currentWorkspace?.name ?? route.workspaceID}
          isOwner={currentWorkspace?.role === "owner"}
          userID={session.user.id}
          onSessionExpired={onSignedOut}
        />
      ) : route.kind === "ci-run" ? (
        <CIRunPage
          key={`${route.workspaceID}/${route.ciRunID}`}
          workspaceID={route.workspaceID}
          ciRunID={route.ciRunID}
          navigate={navigate}
          onSessionExpired={onSignedOut}
        />
      ) : route.kind === "deployment" ? (
        <LiveDeploymentApp
          key={`${route.workspaceID}/${route.deploymentID}`}
          workspaceID={route.workspaceID}
          deploymentID={route.deploymentID}
          loadDeployment={loadDeployment}
          onSessionExpired={onSignedOut}
        />
      ) : route.kind === "channel" ? (
        <DetailPageBoundary
          key={`${session.user.id}/${route.workspaceID}/${route.channelID}`}
        >
          <ChannelPage
            userID={session.user.id}
            navigate={navigate}
            workspaceID={route.workspaceID}
            channelID={route.channelID}
            client={channelClient}
            onSessionExpired={onSignedOut}
            probeSession={probeSession}
            realtimeClient={channelRealtimeClient}
          />
        </DetailPageBoundary>
      ) : route.kind === "document" ? (
        route.documentID ? (
          <DetailPageBoundary key={`${route.workspaceID}/${route.documentID}`}>
            <DocumentPage
              workspaceID={route.workspaceID}
              documentID={route.documentID}
              onSessionExpired={onSignedOut}
            />
          </DetailPageBoundary>
        ) : (
          <DocumentList
            key={`${route.workspaceID}/${route.projectID}`}
            workspaceID={route.workspaceID}
            projectID={route.projectID!}
            onSessionExpired={onSignedOut}
          />
        )
      ) : route.kind === "collaboration" ? (
        <DetailPageBoundary
          key={`${route.workspaceID}/${route.entityType}/${route.entityID}`}
        >
          <CollaborationPage
            userID={session.user.id}
            navigate={navigate}
            workspaceID={route.workspaceID}
            entityType={route.entityType}
            entityID={route.entityID}
            client={collaborationClient}
            onSessionExpired={onSignedOut}
          />
        </DetailPageBoundary>
      ) : (
        <NotFoundView />
      )}
    </WorkbenchShell>
  );
}

class DetailPageBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <main className="workspace-home">
          <h1>无法打开详情</h1>
          <p role="alert">页面加载失败，请重新加载后重试。</p>
          <button type="button" onClick={() => window.location.reload()}>
            重新加载页面
          </button>
        </main>
      );
    }
    return (
      <Suspense
        fallback={
          <main className="workspace-home" aria-busy="true">
            <p role="status">正在加载详情…</p>
          </main>
        }
      >
        {this.props.children}
      </Suspense>
    );
  }
}

function LiveDeploymentApp({
  workspaceID,
  deploymentID,
  loadDeployment,
  onSessionExpired,
}: {
  workspaceID: string;
  deploymentID: string;
  loadDeployment: DeploymentNexusViewLoader;
  onSessionExpired: () => void;
}) {
  const [requestKey, setRequestKey] = useState(0);
  const [state, setState] = useState<NexusViewState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    void loadDeployment(workspaceID, deploymentID, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          setState({ status: "ready", data });
        }
      },
      (error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        if (
          error instanceof DeploymentNexusViewLoadError &&
          error.status === 401
        ) {
          onSessionExpired();
          return;
        }
        setState({ status: "error", message: deploymentErrorMessage(error) });
      },
    );
    return () => controller.abort();
  }, [deploymentID, loadDeployment, onSessionExpired, requestKey, workspaceID]);

  const sourcePath =
    state.status === "ready" && state.data.current.entityType === "deployment"
      ? ciRunPagePath(
          workspaceID,
          state.data.current.ciRun.entityRef.slice("entity://ci-run/".length),
        )
      : null;
  return (
    <>
      {sourcePath ? (
        <nav className="document-toolbar" aria-label="交付来源">
          <a href="/">工作区</a>
          <a href={sourcePath}>查看来源 CI Run</a>
        </nav>
      ) : null}
      <NexusView
        state={state}
        workspaceID={workspaceID}
        onRetry={() => {
          setState({ status: "loading" });
          setRequestKey((key) => key + 1);
        }}
      />
    </>
  );
}

function NotFoundView() {
  return (
    <main className="nexus-layout">
      <section className="state-panel">
        <span className="state-panel__mark" aria-hidden="true">
          ?
        </span>
        <p className="section-kicker">Page not found</p>
        <h1>这个页面不存在</h1>
        <p>请返回 Web Shell，并通过稳定对象路径继续。</p>
        <a className="primary-button button-link" href="/">
          返回 Web Shell
        </a>
      </section>
    </main>
  );
}

function ShellState({
  title,
  message,
  actionLabel,
  onAction,
}: {
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="app-shell">
      <AppHeader note="欢迎回来" brandHref="/" />
      <main className="nexus-layout" aria-busy={onAction === undefined}>
        <section className="state-panel">
          <p className="section-kicker">Session bootstrap</p>
          <h1>{title}</h1>
          <p role={onAction === undefined ? "status" : "alert"}>{message}</p>
          {actionLabel === undefined || onAction === undefined ? null : (
            <button className="primary-button" onClick={onAction} type="button">
              {actionLabel}
            </button>
          )}
        </section>
      </main>
      <AppFooter label="欢迎回来 / M1" />
    </div>
  );
}

function PrototypeApp() {
  const [mode, setMode] = useState<PrototypeMode>("succeeded");

  return (
    <div className="app-shell">
      <AppHeader
        note="静态代表原型 · 非真实工作区数据"
        brandHref="/prototype/nexus-view"
      >
        <div className="state-switcher" aria-label="原型状态检视">
          <span>状态检视</span>
          <div>
            {prototypeModes.map((item) => (
              <button
                aria-pressed={mode === item.id}
                key={item.id}
                onClick={() => setMode(item.id)}
                type="button"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </AppHeader>
      <NexusView
        state={prototypeStates[mode]}
        onRetry={() => setMode("succeeded")}
      />
      <AppFooter label="Representative slice / M0" />
    </div>
  );
}

function AppFooter({ label }: { label: string }) {
  return (
    <footer className="prototype-footer">
      <span>{label}</span>
      <span>Channel · Message · Thread · Decision · Delivery</span>
    </footer>
  );
}

function authErrorMessage(error: unknown): string {
  return error instanceof AuthRequestError
    ? error.userMessage
    : "认证服务暂不可用，请稍后重试。";
}

function deploymentErrorMessage(error: unknown): string {
  return error instanceof DeploymentNexusViewLoadError
    ? error.userMessage
    : "服务没有返回可用的 Nexus View，请稍后重试。";
}
