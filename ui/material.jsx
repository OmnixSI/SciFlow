import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { CacheProvider } from '@emotion/react';
import createCache from '@emotion/cache';
import Alert from '@mui/material/Alert';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CssBaseline from '@mui/material/CssBaseline';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import ListItemButton from '@mui/material/ListItemButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { stages } from '../src/flow.mjs';
import { appearanceThemes } from '../src/appearance.mjs';

const font = '"HarmonyOS Sans SC Black", "PingFang SC", "Microsoft YaHei", sans-serif';
const theme = createTheme({
  cssVariables: { nativeColor: true },
  palette: {
    primary: { main: '#5054b8', dark: '#45489e', light: '#ebedf9', contrastText: '#ffffff' },
    secondary: { main: '#006e62' },
    text: { primary: '#252b3a', secondary: '#565f73' },
    background: { default: '#edf0f5', paper: '#fbfcfe' },
    divider: '#dce1ea',
    success: { main: '#08785d' },
    error: { main: '#ad2e47' },
    warning: { main: '#82510c' },
  },
  typography: {
    fontFamily: font,
    fontSize: 14,
    fontWeightLight: 900,
    fontWeightRegular: 900,
    fontWeightMedium: 900,
    fontWeightBold: 900,
    button: { fontSize: '0.8125rem', textTransform: 'none' },
  },
  shape: { borderRadius: 10 },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        '@font-face': {
          fontFamily: 'HarmonyOS Sans SC Black',
          src: 'url("./fonts/HarmonyOS_Sans_SC_Black.ttf") format("truetype")',
          fontStyle: 'normal',
          fontWeight: 900,
          fontDisplay: 'swap',
        },
        body: { fontSynthesis: 'none' },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true, disableRipple: true },
      styleOverrides: { root: { minHeight: 36, paddingInline: 13, whiteSpace: 'nowrap' } },
    },
    MuiListItemButton: {
      defaultProps: { disableRipple: true },
      styleOverrides: { root: { borderRadius: 10, minHeight: 36, padding: '6px 10px' } },
    },
    MuiChip: {
      styleOverrides: { root: { borderRadius: 8, fontSize: '0.75rem' } },
    },
    MuiAlert: {
      styleOverrides: { root: { borderRadius: 12, alignItems: 'center' } },
    },
    MuiDialogTitle: {
      styleOverrides: { root: { fontSize: '1.15rem', lineHeight: 1.35 } },
    },
  },
});

const cache = createCache({
  key: 'sciflow',
  nonce: document.querySelector('meta[name="sciflow-style-nonce"]')?.content,
});
const roots = new WeakMap();

function paint(parent, children) {
  if (!roots.has(parent)) roots.set(parent, createRoot(parent));
  const root = roots.get(parent);
  flushSync(() => root.render(
    <CacheProvider value={cache}><ThemeProvider theme={theme}>{children}</ThemeProvider></CacheProvider>
  ));
}

const navigationIcons = {
  overview: 'M3.5 4.5h5v5h-5zm8 0h5v5h-5zm-8 8h5v5h-5zm8 0h5v5h-5z',
  team: 'M10 2.8a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4ZM4.5 13.1a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4Zm11 0a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4ZM5.5 13.3l3.3-6.1m2.4 0 3.3 6.1m-7.8 2h6.6',
  knowledge: 'M10 5.4C8.2 3.8 5.8 3.7 2.8 4.2v11.4c2.7-.5 5.2-.4 7.2 1.2 2-1.6 4.5-1.7 7.2-1.2V4.2c-3-.5-5.4-.4-7.2 1.2Zm0 0v11.4',
  webBoard: 'M3.3 4.4h13.4v9.1H3.3zm6.7 9.2v3M7 16.6h6',
  modules: 'm10 3 7 4-7 4-7-4zm-7 7.7 7 4 7-4m-14 3.7 7 4 7-4',
  settings: 'M4 5h12M4 10h12M4 15h12M8 3v4m4 1v4m-4 1v4',
};

function LineIcon({ path, size = 17 }) {
  return <svg aria-hidden="true" viewBox="0 0 20 20" width={size} height={size} fill="none"
    stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round">
    <path d={path} />
  </svg>;
}

function WindowControls() {
  const actions = [
    ['close', '关闭窗口', 'M7 7l6 6M13 7l-6 6'],
    ['minimize', '最小化窗口', 'M6 10h8'],
    ['hide', '隐藏窗口', 'M10 5.5v7m-2.8-2.6 2.8 2.6 2.8-2.6M6 15h8'],
  ];
  return <div className="window-controls" role="group" aria-label="窗口控制">
    {actions.map(([id, label, path]) => <button type="button" className={'window-control ' + id}
      key={id} aria-label={label} title={id === 'hide' ? '隐藏窗口，可从系统托盘或菜单栏恢复' : label}
      data-do="windowControl" data-id={id}>
      <span className="window-control-dot"><LineIcon path={path} size={13} /></span>
    </button>)}
  </div>;
}

function Navigation({ view, project, projects, job, version, caseCount }) {
  const navigate = (id, title, extra = null) => (
    <ListItemButton key={id} component="button" type="button"
      role={undefined} selected={view === id} aria-current={view === id ? 'page' : undefined}
      data-do="navigate" data-id={id} className="nav-item">
      {navigationIcons[id] && <LineIcon path={navigationIcons[id]} />}
      <span className="nav-text">{title}</span>{extra}
    </ListItemButton>
  );
  return (
    <Box component="aside" className="sidebar">
      {project && <div className="project-switch">
        <label htmlFor="project-choice">当前项目</label>
        <select key={project.id} id="project-choice" data-change="project" defaultValue={project.id}>
          {projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </div>}
      <Box component="nav" className="side-nav" aria-label="科研工作流">
        {navigate('overview', '项目路线')}
        {navigate('team', '命题协作')}
        {navigate('knowledge', '本地知识库')}
        <div className="nav-label">研究阶段</div>
        <div className="nav-stages">{stages.map(stage => {
          const complete = Boolean(project?.selected[stage.id]);
          const running = job?.stage === stage.id;
          return navigate(stage.id, stage.title, <span role="img"
            className={'dot ' + (running ? 'active' : complete ? 'done' : 'pending')}
            aria-label={running ? '正在运行' : complete ? '已有交接' : '待完成'} />);
        })}</div>
        <div className="side-rule" />
        {navigate('webBoard', '网页设备连接')}
        {navigate('modules', '模块库', caseCount > 0 ? <span className="nav-count">{caseCount}</span> : null)}
        {navigate('settings', '模型连接')}
      </Box>
      <div className="sidebar-bottom"><span className="dot done" aria-hidden="true" />本地工作区<span>{version}</span></div>
    </Box>
  );
}

export function paintWorkspace(parent, { view, content, project, projects, job, version, caseCount, appearance }) {
  const complete = Object.keys(project?.selected ?? {}).length;
  const themeChoice = appearanceThemes[appearance?.mode];
  const title = stages.find(stage => stage.id === view)?.title ??
    ({ overview: '项目路线', settings: '模型连接', modules: '模块库', knowledge: '本地知识库', team: '命题协作', webBoard: '网页设备连接' })[view] ?? '项目路线';
  paint(parent, <>
    <CssBaseline />
    <AppBar component="header" color="inherit" elevation={0} position="static" className="topbar">
      <div className="title-origin">
        <WindowControls />
        <div className="brand">
          <img className="brand-icon" src="/web/public/favicon.svg" width={28} height={28} alt="" />
          <strong>SciFlow</strong><span>研路</span>
        </div>
      </div>
      <div className="toolbar">
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }} className="crumb">
          <Typography component="span" color="text.secondary" variant="body2">工作区</Typography>
          <span aria-hidden="true">›</span>
          <Typography component="span" variant="body2">{title}</Typography>
        </Stack>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }} className="toolbar-actions">
          <Button data-do="appearance" variant="text" aria-label="外观设置" title="外观设置"
            startIcon={<LineIcon path="M4.2 11.2C2 7.9 5.5 3.5 10 3.5c4 0 7.2 2.8 7.2 6.1 0 2.3-1.3 3.2-3.4 3.2h-.9a1.2 1.2 0 0 0-1 1.9c.8 1.2.2 2.2-1.3 2.2-2.6 0-4.7-2.9-6.4-5.7ZM6.8 8.4h.01M10.2 6.8h.01m3.3 1.6h.01" />}>
            {appearance?.mode === 'standard' || themeChoice?.communityId ? '外观' : (themeChoice?.label ?? '外观')}
          </Button>
          {project && <Chip size="small" variant="outlined" className="top-progress"
            label={complete + ' / ' + stages.length + ' 阶段'} />}
          <Button data-do="openWindow" data-id={view} variant="text">在新窗口打开</Button>
          <Button data-do="new" variant="outlined">新建项目</Button>
          {job && <Button data-do="stop" color="error" variant="contained" disabled={job.stopping}>
            {job.stopping ? '正在停止…' : '停止运行'}
          </Button>}
          {!job && project && <Button data-do="auto" variant="contained">
            {complete === stages.length ? '检查流程' : '自动推进'}
          </Button>}
        </Stack>
      </div>
    </AppBar>
    <Navigation {...{ view, project, projects, job, version, caseCount }} />
    <div className="workspace">
      {job && <Paper square elevation={0} role="status" className="jobbar">
        <LinearProgress aria-label="正在执行" />
        <div><strong>{job.text}</strong><span>{stages.find(stage => stage.id === job.stage)?.title || '本地控制台'}</span></div>
      </Paper>}
      <Box component="main" className="main" id="main" tabIndex={-1}>
        <div className="page-content" dangerouslySetInnerHTML={{ __html: content }} />
      </Box>
    </div>
  </>);
}

export function paintDialog(parent, { title, content, description, submitLabel, instance }) {
  const children = <>
    <DialogTitle component="h2" id="modal-title" sx={{ pr: 6 }}>{title}</DialogTitle>
    <IconButton type="button" data-do="closeDialog" aria-label="关闭对话框"
      size="small" sx={{ position: 'absolute', top: 13, right: 14, width: 32, height: 32 }}>×</IconButton>
    <DialogContent dividers className="dialog-content">
      {description && <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{description}</Typography>}
      <div dangerouslySetInnerHTML={{ __html: content }} />
      {submitLabel && <p className="form-error" role="alert" />}
    </DialogContent>
    <DialogActions sx={{ py: 1.4, px: 2.5 }}>
      <Button type="button" data-do="closeDialog">{submitLabel ? '取消' : '关闭'}</Button>
      {submitLabel && <Button type="submit" variant="contained">{submitLabel}</Button>}
    </DialogActions>
  </>;
  // A new form must not inherit edits from a different task.
  paint(parent, submitLabel ? <Box key={instance} component="form">{children}</Box> :
    <Box key={instance}>{children}</Box>);
}

export function paintNotice(parent, notice) {
  const severity = ['error', 'warning', 'success'].includes(notice?.type) ? notice.type : 'info';
  paint(parent, notice ? <Alert elevation={3} severity={severity} className="toast"
    action={<IconButton size="small" color="inherit" data-do="dismiss" aria-label="关闭通知">×</IconButton>}>
    {notice.text}
  </Alert> : null);
}
