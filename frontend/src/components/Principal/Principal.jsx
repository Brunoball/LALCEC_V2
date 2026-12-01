import React, { useEffect, useMemo, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { createPortal } from "react-dom";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faBars,
  faChartLine,
  faChevronDown,
  faChevronLeft,
  faChevronRight,
  faGear,
  faPills,
  faReceipt,
  faRightFromBracket,
  faRobot,
  faTags,
  faUsers,
  faWallet,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import {
  clearSession,
  getSession,
  openAuthenticatedTab,
} from "../_shared/auth/session";
import { apiPost } from "../_shared/api/apiClient";
import { BOT_PANEL_ROUTE } from "../../config/config";
import { botPanelGet } from "../BotPanel/api/botApi";
import { subscribeBotUpdates } from "../BotPanel/api/botUpdates";
import notificationSound from "../BotPanel/notificacion/notificacion.mp3";
import logoLalcec from "../../imagenes/logo_lalcec_sf.png";
import ModalPerfil from "../Perfil/ModalPerfil";
import "./principal.css";

const APP_NAME = "Gestión de Socios";

const NAV_ITEMS = [
  {
    key: "administracion",
    label: "Administración",
    path: "/panel",
    icon: faChartLine,
  },
  {
    key: "socios",
    label: "Socios",
    path: "/socios",
    defaultPath: "/socios/personas",
    icon: faUsers,
    children: [
      { key: "socios-personas", label: "Socios", path: "/socios/personas" },
      { key: "socios-empresas", label: "Empresas", path: "/socios/empresas" },
      { key: "socios-familias", label: "Familias", path: "/socios/familias" },
    ],
  },
  { key: "cuotas", label: "Cuotas", path: "/cuotas", icon: faReceipt },
  {
    key: "categorias",
    label: "Categorías",
    path: "/categorias",
    defaultPath: "/categorias",
    icon: faTags,
    children: [
      { key: "categorias-listado", label: "Categorías", path: "/categorias" },
      {
        key: "categorias-descuentos",
        label: "Descuentos familiares",
        path: "/categorias/descuentos",
      },
    ],
  },
  {
    key: "bot-whatsapp",
    label: "Bot WhatsApp",
    path: BOT_PANEL_ROUTE,
    icon: faRobot,
    external: true,
  },
  {
    key: "medicamentos",
    label: "Banco de Drogas",
    path: "/medicamentos",
    defaultPath: "/medicamentos/stock",
    icon: faPills,
    // Sectores plegables con los mismos enlaces visuales del menú global.
    children: [
      { key: "med-stock", label: "Stock", path: "/medicamentos/stock", section: "Medicamentos" },
      { key: "med-prestamos", label: "Préstamos", path: "/medicamentos/prestamos" },
      { key: "dolor-stock", label: "Stock", path: "/medicamentos/dolor/stock", section: "Tratamiento del dolor" },
      { key: "dolor-entregas", label: "Entregas", path: "/medicamentos/dolor/entregas" },
    ],
  },
  {
    key: "contable",
    label: "Contabilidad",
    path: "/contable",
    defaultPath: "/contable/ingresos",
    icon: faWallet,
    children: [
      { key: "contable-ingresos", label: "Ingresos", path: "/contable/ingresos" },
      { key: "contable-egresos", label: "Egresos", path: "/contable/egresos" },
      { key: "contable-resumen", label: "Resumen", path: "/contable/resumen" },
    ],
  },
];

const GROUP_CLICK_DELAY = 0;
const SIDEBAR_STORAGE_KEY = "lalcec.sidebar.expanded";
const MOBILE_NAV_QUERY = "(max-width: 720px)";

const getInitialSidebarExpanded = () => {
  try {
    // Abierto por defecto; la elección manual se conserva al recargar.
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
};

const toBotNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const formatBotBadge = (value) => {
  const number = Math.max(0, toBotNumber(value));
  if (number <= 0) return "";
  return number > 99 ? "99+" : String(number);
};

const getBotChatId = (chat) =>
  String(chat?.wa_id || chat?.id || chat?.telefono || "").trim();

const getBotChatSummary = (chat) => {
  const unread = Math.max(0, toBotNumber(chat?.unread || 0));
  const pendingQueries = Math.max(
    0,
    toBotNumber(chat?.consultas_pendientes || chat?.pending_consultas || 0),
  );
  const pendingReceipts = Math.max(
    0,
    toBotNumber(
      chat?.comprobantes_pendientes || chat?.pending_comprobantes || 0,
    ),
  );
  const priority = String(
    chat?.prioridad || chat?.notificacion_tipo || chat?.tipo_notificacion || "",
  )
    .trim()
    .toLowerCase();

  return {
    id: getBotChatId(chat),
    unread,
    pendingQueries,
    pendingReceipts,
    priority,
  };
};

const calculateBotNotificationsFromChats = (rows) => {
  const chats = Array.isArray(rows) ? rows : [];
  let normal = 0;
  let urgent = 0;
  let approval = 0;
  const snapshot = [];

  for (const chat of chats) {
    const summary = getBotChatSummary(chat);
    // El backend calcula es_consulta=1 y consulta_atendida=0 en la misma
    // consulta de chats. No hace falta abrir una petición por conversación.
    const pendingQueries = summary.pendingQueries;

    const isReceiptAlert =
      summary.priority === "aprobacion_comprobante" ||
      summary.priority === "comprobante_pendiente" ||
      summary.priority.includes("comprobante");

    const approvalsForChat =
      summary.pendingReceipts > 0
        ? summary.pendingReceipts
        : isReceiptAlert
          ? Math.max(1, Math.min(summary.unread, 1))
          : 0;

    const urgentForChat = Math.min(summary.unread, pendingQueries);
    const classifiedForChat = Math.min(
      summary.unread,
      urgentForChat + Math.min(summary.unread, approvalsForChat),
    );

    urgent += urgentForChat;
    approval += approvalsForChat;
    normal += Math.max(0, summary.unread - classifiedForChat);

    snapshot.push({
      id: summary.id,
      unread: summary.unread,
      urgentCount: urgentForChat,
      pendingQueries,
      attentionToken: String(chat?.ultima_consulta_id || "0"),
    });
  }

  return {
    badges: { normal, urgent, approval },
    snapshot,
  };
};

const getGroupKeyForPath = (pathname) =>
  NAV_ITEMS.find(
    (item) =>
      item.children &&
      (pathname === item.path || pathname.startsWith(`${item.path}/`)),
  )?.key || null;

const getMedicationSectionForPath = (pathname) => {
  if (!pathname.startsWith("/medicamentos/")) return null;
  return pathname === "/medicamentos/dolor" || pathname.startsWith("/medicamentos/dolor/")
    ? "dolor"
    : "med";
};

function LogoutModal({ open, onClose, onConfirm }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div
      className="pp-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pp-logout-modal-title"
    >
      <div className="pp-modal pp-modal--danger">
        <div className="pp-modal__icon" aria-hidden="true">
          <FontAwesomeIcon icon={faRightFromBracket} />
        </div>
        <h3 id="pp-logout-modal-title" className="pp-modal__title">
          Confirmar cierre de sesión
        </h3>
        <p className="pp-modal__text">
          ¿Estás seguro de que deseas cerrar la sesión?
        </p>
        <div className="pp-modal__actions">
          <button
            className="pp-btn pp-btn--ghost"
            type="button"
            onClick={onClose}
          >
            Cancelar
          </button>
          <button
            className="pp-btn pp-btn--danger"
            type="button"
            onClick={onConfirm}
          >
            Confirmar
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default function Principal() {
  const location = useLocation();
  const navigate = useNavigate();
  const session = getSession();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarExpanded, setSidebarExpanded] = useState(getInitialSidebarExpanded);
  const [isMobileNavigation, setIsMobileNavigation] = useState(() =>
    window.matchMedia?.(MOBILE_NAV_QUERY)?.matches ?? false,
  );
  const [perfilOpen, setPerfilOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [openGroupKey, setOpenGroupKey] = useState(() =>
    getGroupKeyForPath(location.pathname),
  );
  const [openMedicationSection, setOpenMedicationSection] = useState(() =>
    getMedicationSectionForPath(location.pathname),
  );
  const groupClickTimer = useRef(null);
  const logoutInProgress = useRef(false);

  const [botNotifications, setBotNotifications] = useState({
    normal: 0,
    urgent: 0,
    approval: 0,
  });
  const botNotificationAudioRef = useRef(null);
  const botNotificationUserInteractedRef = useRef(false);
  const botNotificationAudioUnlockedRef = useRef(false);
  const botNotificationAudioContextRef = useRef(null);
  const previousBotChatsRef = useRef([]);
  const firstBotChatsLoadRef = useRef(true);

  useEffect(() => {
    const query = window.matchMedia?.(MOBILE_NAV_QUERY);
    if (!query) return undefined;
    const onChange = (event) => {
      setIsMobileNavigation(event.matches);
      setDrawerOpen(false);
    };
    if (query.addEventListener) {
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    }
    query.addListener(onChange);
    return () => query.removeListener(onChange);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarExpanded));
    } catch {
      // El menú sigue funcionando si el navegador bloquea el almacenamiento.
    }
  }, [sidebarExpanded]);

  useEffect(() => {
    setDrawerOpen(false);
    setOpenGroupKey(getGroupKeyForPath(location.pathname));
    setOpenMedicationSection(getMedicationSectionForPath(location.pathname));
  }, [location.pathname]);

  useEffect(() => {
    if (openGroupKey !== "medicamentos") setOpenMedicationSection(null);
  }, [openGroupKey]);

  useEffect(
    () => () => {
      if (groupClickTimer.current) clearTimeout(groupClickTimer.current);
    },
    [],
  );

  useEffect(() => {
    try {
      botNotificationUserInteractedRef.current =
        Boolean(navigator?.userActivation?.hasBeenActive) ||
        botNotificationUserInteractedRef.current;
    } catch {}

    const unlockBotNotificationAudio = () => {
      botNotificationUserInteractedRef.current = true;

      // Dejamos un AudioContext habilitado como respaldo. Esto evita que el
      // navegador silencie la alerta varios segundos después del primer clic.
      try {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass && !botNotificationAudioContextRef.current) {
          botNotificationAudioContextRef.current = new AudioContextClass();
        }
        const context = botNotificationAudioContextRef.current;
        if (context?.state === "suspended") {
          const resumePromise = context.resume();
          if (resumePromise && typeof resumePromise.catch === "function") {
            resumePromise.catch(() => {});
          }
        }
      } catch {}

      // También desbloqueamos explícitamente el MP3 durante el gesto del usuario.
      // Se reproduce muteado y se detiene enseguida, por lo que no se oye nada.
      if (!botNotificationAudioUnlockedRef.current) {
        const audio = botNotificationAudioRef.current;
        if (audio) {
          try {
            const previousMuted = audio.muted;
            audio.muted = true;
            audio.currentTime = 0;
            const playPromise = audio.play();
            if (playPromise && typeof playPromise.then === "function") {
              playPromise
                .then(() => {
                  audio.pause();
                  audio.currentTime = 0;
                  audio.muted = previousMuted;
                  botNotificationAudioUnlockedRef.current = true;
                })
                .catch(() => {
                  audio.muted = previousMuted;
                });
            } else {
              audio.pause();
              audio.currentTime = 0;
              audio.muted = previousMuted;
              botNotificationAudioUnlockedRef.current = true;
            }
          } catch {}
        }
      }
    };

    window.addEventListener("pointerdown", unlockBotNotificationAudio, { passive: true });
    window.addEventListener("keydown", unlockBotNotificationAudio);

    return () => {
      window.removeEventListener("pointerdown", unlockBotNotificationAudio);
      window.removeEventListener("keydown", unlockBotNotificationAudio);
      try {
        botNotificationAudioContextRef.current?.close?.();
      } catch {}
      botNotificationAudioContextRef.current = null;
    };
  }, []);

  useEffect(() => {
    let mounted = true;

    const playFallbackAttentionTone = () => {
      const renderTone = () => {
        try {
          const context = botNotificationAudioContextRef.current;
          if (!context || context.state === "closed") return;

          const oscillator = context.createOscillator();
          const gain = context.createGain();
          const now = context.currentTime;

          oscillator.type = "sine";
          oscillator.frequency.setValueAtTime(880, now);
          oscillator.frequency.exponentialRampToValueAtTime(660, now + 0.18);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.exponentialRampToValueAtTime(0.16, now + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

          oscillator.connect(gain);
          gain.connect(context.destination);
          oscillator.start(now);
          oscillator.stop(now + 0.24);
        } catch {}
      };

      try {
        const context = botNotificationAudioContextRef.current;
        if (!context || context.state === "closed") return;
        if (context.state === "suspended") {
          const resumed = context.resume();
          if (resumed && typeof resumed.then === "function") {
            resumed.then(renderTone).catch(() => {});
            return;
          }
        }
        renderTone();
      } catch {}
    };

    const playUrgentNotificationSound = () => {
      const audio = botNotificationAudioRef.current;
      if (!audio) {
        playFallbackAttentionTone();
        return;
      }

      try {
        audio.muted = false;
        audio.pause();
        audio.currentTime = 0;
        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(() => playFallbackAttentionTone());
        }
      } catch {
        playFallbackAttentionTone();
      }
    };

    const refreshBotNotifications = async () => {
      try {
        const data = await botPanelGet("panel_chats");
        if (!mounted || !Array.isArray(data?.chats)) return;

        const { badges, snapshot } = calculateBotNotificationsFromChats(
          data.chats,
        );

        if (firstBotChatsLoadRef.current) {
          firstBotChatsLoadRef.current = false;
        } else {
          const previousChats = previousBotChatsRef.current;

          // Sonido SOLO por una nueva solicitud real de atención personalizada.
          // Un mensaje normal, aunque llegue en un chat que esté en modo manual,
          // no altera pendingQueries/attentionToken y por eso no suena.
          const mustPlayUrgent = snapshot.some((nextChat) => {
            const previousChat = previousChats.find(
              (chat) => chat.id === nextChat.id,
            );
            const previousPending = Number(previousChat?.pendingQueries || 0);
            const previousUrgentCount = Number(previousChat?.urgentCount || 0);
            const pendingIncreased = nextChat.pendingQueries > previousPending;
            const becameUrgent =
              nextChat.urgentCount > 0 && previousUrgentCount === 0;
            const tokenChanged =
              nextChat.urgentCount > 0 &&
              Number(nextChat.attentionToken) > Number(previousChat?.attentionToken || 0);

            return pendingIncreased || becameUrgent || tokenChanged;
          });

          if (mustPlayUrgent) {
            playUrgentNotificationSound();
          }
        }

        previousBotChatsRef.current = snapshot;
        setBotNotifications({
          normal: Math.max(0, toBotNumber(badges.normal)),
          urgent: Math.max(0, toBotNumber(badges.urgent)),
          approval: Math.max(0, toBotNumber(badges.approval)),
        });
      } catch (error) {
        // El monitor reintenta con espera creciente y mantiene los contadores.
        throw error;
      }
    };

    const unsubscribe = subscribeBotUpdates(refreshBotNotifications);
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const activeLabel = useMemo(() => {
    const configurationLabels = {
      "/configuracion": "Configuración",
      "/configuracion/usuarios": "Usuarios y roles",
      "/configuracion/catalogos": "Catálogos generales",
      "/configuracion/contable": "Configuración contable",
      "/configuracion/medicamentos": "Configuración de medicamentos",
    };
    if (configurationLabels[location.pathname]) {
      return configurationLabels[location.pathname];
    }
    if (location.pathname.startsWith("/configuracion")) return "Configuración";
    for (const item of NAV_ITEMS) {
      if (item.key === 'medicamentos') {
        if (location.pathname.startsWith('/medicamentos/dolor/entregas')) return 'Tratamiento del dolor · Entregas';
        if (location.pathname.startsWith('/medicamentos/dolor/stock')) return 'Tratamiento del dolor · Stock';
        if (location.pathname.startsWith('/medicamentos/prestamos')) return 'Medicamentos · Préstamos';
        if (location.pathname.startsWith('/medicamentos/stock')) return 'Medicamentos · Stock';
      }
      const child = item.children?.find(entry => location.pathname === entry.path);
      if (child) return child.label;
      if (
        location.pathname === item.path ||
        location.pathname.startsWith(`${item.path}/`)
      )
        return item.label;
    }
    return "Administración";
  }, [location.pathname]);

  const logout = () => {
    if (logoutInProgress.current) return;
    logoutInProgress.current = true;
    setLogoutOpen(false);

    // apiPost toma el token antes del primer await. El cierre local puede ser
    // inmediato y la invalidación del servidor queda como una tarea best-effort.
    void apiPost("auth_logout", {}).catch(() => {
      // La sesión local ya se cerró aunque el servidor la hubiera vencido.
    });

    clearSession();
    navigate("/", { replace: true });
  };

  const clearGroupClickTimer = () => {
    if (!groupClickTimer.current) return;
    clearTimeout(groupClickTimer.current);
    groupClickTimer.current = null;
  };

  const toggleNavigation = () => {
    if (isMobileNavigation) {
      setDrawerOpen((current) => !current);
    } else {
      setSidebarExpanded((current) => !current);
    }
  };

  const navigationExpanded = isMobileNavigation ? drawerOpen : sidebarExpanded;
  const navigationToggleLabel = navigationExpanded ? "Contraer menú" : "Expandir menú";

  const toggleGroup = (item, event) => {
    clearGroupClickTimer();

    // El segundo clic pertenece al doble clic: la navegación se resuelve
    // exclusivamente en handleGroupDoubleClick.
    if (event.detail > 1) return;

    // En modo compacto, los iconos siguen siendo accesos directos.
    // Solo el botón de la barra superior modifica el ancho del menú.
    if (!isMobileNavigation && !sidebarExpanded) {
      setOpenGroupKey(item.key);
      navigate(item.defaultPath || item.path);
      return;
    }

    groupClickTimer.current = setTimeout(() => {
      setOpenGroupKey((currentKey) =>
        currentKey === item.key ? null : item.key,
      );
      groupClickTimer.current = null;
    }, GROUP_CLICK_DELAY);
  };

  const handleGroupDoubleClick = (item, event) => {
    event.preventDefault();
    clearGroupClickTimer();
    if (!isMobileNavigation && !sidebarExpanded) return;
    setOpenGroupKey(item.key);
    setDrawerOpen(false);
    navigate(item.defaultPath || item.path);
  };

  const closeOpenGroup = () => {
    clearGroupClickTimer();
    setOpenGroupKey(null);
  };

  const botNotificationTitle = [
    botNotifications.normal > 0
      ? `${botNotifications.normal} mensaje${botNotifications.normal === 1 ? "" : "s"} sin leer`
      : null,
    botNotifications.urgent > 0
      ? `${botNotifications.urgent} de atención personalizada`
      : null,
    botNotifications.approval > 0
      ? `${botNotifications.approval} comprobante${botNotifications.approval === 1 ? "" : "s"} pendiente${botNotifications.approval === 1 ? "" : "s"} de aprobación`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="pp-shell">
      <audio
        ref={botNotificationAudioRef}
        preload="auto"
        src={notificationSound}
      />
      <header className="mov-topbar">
        <div className="mov-topbar__left">
          <button
            className="pp-burger"
            type="button"
            onClick={toggleNavigation}
            aria-label={navigationToggleLabel}
            aria-expanded={navigationExpanded}
            aria-controls="pp-main-sidebar"
            title={navigationToggleLabel}
          >
            <FontAwesomeIcon icon={isMobileNavigation ? faBars : sidebarExpanded ? faChevronLeft : faChevronRight} />
          </button>
          <div className="mov-topbar__logo mov-topbar__appBrand">
            <span className="mov-topbar__appBrandMark mov-topbar__appBrandMark--image">
              <img src={logoLalcec} alt="Logo LALCEC" />
            </span>
            <span className="mov-topbar__brandText">
              <strong>LALCEC</strong>
              <small>Sistema Gestión de Socios</small>
            </span>
          </div>
        </div>
        <div className="mov-topbar__right">
          <div className="mov-topbar__section">{activeLabel}</div>
          <button
            className={`pp-topbarConfig ${location.pathname.startsWith("/configuracion") ? "is-active" : ""}`}
            type="button"
            onClick={() => navigate("/configuracion")}
            title="Configuración"
            aria-label="Abrir configuración"
          >
            <FontAwesomeIcon icon={faGear} />
          </button>
          <button
            className="mov-topbar__usericon has-logo"
            type="button"
            onClick={() => setPerfilOpen(true)}
            title="Perfil"
            aria-label="Abrir perfil"
          >
            <img
              className="mov-topbar__userlogo"
              src={logoLalcec}
              alt="LALCEC San Francisco"
            />
          </button>
          <button
            className="pp-topbarLogout"
            type="button"
            onClick={() => setLogoutOpen(true)}
            title="Cerrar sesión"
          >
            <FontAwesomeIcon icon={faRightFromBracket} />
          </button>
        </div>
      </header>

      <div
        className={`pp-drawerOverlay ${drawerOpen ? "is-open" : ""}`}
        onMouseDown={() => setDrawerOpen(false)}
      />
      <aside
        id="pp-main-sidebar"
        className={`pp-sidebar ${sidebarExpanded ? "is-expanded" : "is-collapsed"} ${drawerOpen ? "is-drawerOpen" : ""}`}
      >
        <div className="pp-drawerHeader">
          <div
            className="pp-drawerBrand"
            onClick={() => navigate("/panel")}
            role="button"
            tabIndex={0}
          >
            <div className="pp-drawerBrand__mark pp-drawerBrand__mark--image">
              <img src={logoLalcec} alt="Logo LALCEC" />
            </div>
            <div className="pp-drawerBrand__txt">
              <div className="pp-drawerBrand__t">LALCEC</div>
              <div className="pp-drawerBrand__s">Sistema Gestión de Socios</div>
            </div>
          </div>
          <button
            className="pp-drawerClose"
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Cerrar menú"
            title="Cerrar menú"
          >
            <FontAwesomeIcon icon={faXmark} />
          </button>
        </div>

        <div
          className="pp-brand panel_contable"
          onClick={() => navigate("/panel")}
          role="button"
          tabIndex={0}
        >
          <div className="pp-brand__mark pp-brand__mark--image">
            <img className="pp-brand__logo" src={logoLalcec} alt="Logo LALCEC" />
          </div>
          <div className="pp-brand__text">
            <div className="pp-brand__title">LALCEC</div>
            <div className="pp-brand__subtitle">Sistema Gestión de Socios</div>
          </div>
        </div>

        <nav className="pp-nav" aria-label="Navegación principal">
          {NAV_ITEMS.map((item) => {
            const active =
              location.pathname === item.path ||
              location.pathname.startsWith(`${item.path}/`);
            const groupOpen = Boolean(
              item.children && openGroupKey === item.key,
            );
            const groupVisible = groupOpen && (isMobileNavigation || sidebarExpanded);
            return (
              <div
                className={`pp-navGroup ${item.children ? "has-sub" : ""} ${groupOpen ? "is-open" : ""} ${item.key === "medicamentos" ? "pp-navGroup--medicamentos" : ""}`}
                key={item.key}
              >
                {item.external ? (
                  <button
                    className="pp-nav__item"
                    type="button"
                    title={
                      item.key === "bot-whatsapp" && botNotificationTitle
                        ? `Abrir Bot WhatsApp · ${botNotificationTitle}`
                        : `${item.label} · Abrir en una pestaña nueva`
                    }
                    aria-label={
                      item.key === "bot-whatsapp" && botNotificationTitle
                        ? `Abrir Bot WhatsApp. ${botNotificationTitle}`
                        : undefined
                    }
                    onClick={() => {
                      closeOpenGroup();
                      setDrawerOpen(false);
                      openAuthenticatedTab(item.path);
                    }}
                  >
                    <span
                      className={`pp-nav__icon ${item.key === "bot-whatsapp" ? "pp-nav__icon--bot" : ""}`}
                    >
                      <FontAwesomeIcon icon={item.icon} />
                      {item.key === "bot-whatsapp" && botNotifications.approval > 0 ? (
                        <span
                          className="pp-navBotBadge pp-navBotBadge--approval"
                          aria-label={`Comprobantes pendientes de aprobación: ${botNotifications.approval}`}
                          title={`Comprobantes para aprobar: ${botNotifications.approval}`}
                        >
                          {formatBotBadge(botNotifications.approval)}
                        </span>
                      ) : null}
                      {item.key === "bot-whatsapp" && botNotifications.normal > 0 ? (
                        <span
                          className="pp-navBotBadge pp-navBotBadge--normal"
                          aria-label={`Notificaciones normales: ${botNotifications.normal}`}
                          title={`Mensajes sin leer: ${botNotifications.normal}`}
                        >
                          {formatBotBadge(botNotifications.normal)}
                        </span>
                      ) : null}
                      {item.key === "bot-whatsapp" && botNotifications.urgent > 0 ? (
                        <span
                          className="pp-navBotBadge pp-navBotBadge--urgent"
                          aria-label={`Notificaciones urgentes: ${botNotifications.urgent}`}
                          title={`Atención personalizada: ${botNotifications.urgent}`}
                        >
                          {formatBotBadge(botNotifications.urgent)}
                        </span>
                      ) : null}
                    </span>
                    <span className="pp-nav__label">{item.label}</span>
                  </button>
                ) : item.children ? (
                  <button
                    className={`pp-nav__item ${active ? "is-active" : ""}`}
                    type="button"
                    aria-expanded={groupVisible}
                    onClick={(event) => toggleGroup(item, event)}
                    onDoubleClick={(event) =>
                      handleGroupDoubleClick(item, event)
                    }
                    title={!isMobileNavigation && !sidebarExpanded
                      ? `${item.label} · Ingresar (expandí el menú para ver más opciones)`
                      : `${item.label} · Un clic para desplegar; doble clic para ingresar`}
                  >
                    <span className="pp-nav__icon">
                      <FontAwesomeIcon icon={item.icon} />
                    </span>
                    <span className="pp-nav__label">{item.label}</span>
                  </button>
                ) : (
                  <NavLink
                    className={({ isActive }) =>
                      `pp-nav__item ${isActive ? "is-active" : ""}`
                    }
                    to={item.path}
                    title={item.label}
                    onClick={closeOpenGroup}
                  >
                    <span className="pp-nav__icon">
                      <FontAwesomeIcon icon={item.icon} />
                    </span>
                    <span className="pp-nav__label">{item.label}</span>
                  </NavLink>
                )}
                {item.children ? (
                  <div className="pp-navSub" aria-hidden={!groupVisible}>
                    {item.key === "medicamentos" ? (
                      [
                        { key: "med", label: "Medicamentos" },
                        { key: "dolor", label: "Tratamiento del dolor" },
                      ].map((section) => {
                        const children = item.children.filter((child) => child.key.startsWith(`${section.key}-`));
                        const sectionOpen = groupVisible && openMedicationSection === section.key;
                        const sectionActive = children.some((child) => location.pathname === child.path || location.pathname.startsWith(`${child.path}/`));
                        return (
                          <div className={`pp-navSection ${sectionOpen ? "is-open" : ""}`} key={section.key}>
                            <button
                              type="button"
                              className={`pp-navSub__item pp-navSection__toggle ${sectionActive ? "is-active" : ""}`}
                              aria-expanded={sectionOpen}
                              aria-controls={`pp-nav-section-${section.key}`}
                              tabIndex={groupVisible ? undefined : -1}
                              onClick={() => setOpenMedicationSection((current) => current === section.key ? null : section.key)}
                            >
                              <span className="pp-navSub__label">{section.label}</span>
                              <FontAwesomeIcon className="pp-navSection__chevron" icon={faChevronDown} />
                            </button>
                            <div id={`pp-nav-section-${section.key}`} className="pp-navSection__body" aria-hidden={!sectionOpen}>
                              <div className="pp-navSection__clip">
                                <div className="pp-navSection__links">
                                  {children.map((child) => (
                                    <NavLink key={child.key} end={false} tabIndex={sectionOpen ? undefined : -1}
                                      className={({ isActive }) => `pp-navSub__item ${isActive ? "is-active" : ""}`} to={child.path}>
                                      <span className="pp-navSub__dot" />
                                      <span className="pp-navSub__label">{child.label}</span>
                                    </NavLink>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    ) : item.children.map((child) => (
                      <NavLink key={child.key} end tabIndex={groupVisible ? undefined : -1}
                        className={({ isActive }) => `pp-navSub__item ${isActive ? "is-active" : ""}`}
                        to={child.path}>
                        <span className="pp-navSub__dot" />
                        <span className="pp-navSub__label">{child.label}</span>
                      </NavLink>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </nav>
      </aside>

      <main className="pp-content">
        <div className="pp-content__inner">
          <Outlet />
        </div>
      </main>
      <ModalPerfil
        open={perfilOpen}
        onClose={() => setPerfilOpen(false)}
        usuario={session?.usuario}
        logoSrc={logoLalcec}
        onConfigRequest={() => {
          setPerfilOpen(false);
          navigate("/configuracion");
        }}
      />
      <LogoutModal
        open={logoutOpen}
        onClose={() => setLogoutOpen(false)}
        onConfirm={logout}
      />
    </div>
  );
}
