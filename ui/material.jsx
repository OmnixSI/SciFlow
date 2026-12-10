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

const font = '"HarmonyOS Sans SC Black", "PingFang SC", "Microsoft YaHei", sans-serif';
const theme = createTheme({
  cssVariables: true,
  palette: {
    primary: { main: '#3f4fbb', dark: '#2d3992', light: '#edf0ff' },
    secondary: { main: '#006e62' },
    text: { primary: '#1d2540', secondary: '#536179' },
    background: { default: '#f0f3fa', paper: '#ffffff' },
    divider: '#dce2ef',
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
  shape: { borderRadius: 12 },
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
      styleOverrides: { root: { minHeight: 37, paddingInline: 15, whiteSpace: 'nowrap' } },
    },
    MuiListItemButton: {
      defaultProps: { disableRipple: true },
      styleOverrides: { root: { borderRadius: 9, minHeight: 41, padding: '8px 12px' } },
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

function Navigation({ view, project, projects, job, version, caseCount }) {
  const navigate = (id, title, extra = null) => (
    <ListItemButton key={id} component="button" type="button"
      role={undefined} selected={view === id} aria-current={view === id ? 'page' : undefined}
      data-do="navigate" data-id={id}
      sx={{
        width: '100%', gap: 1.2, color: '#ced7f2', textAlign: 'left',
        '&:hover': { bgcolor: '#28365e' },
        '&.Mui-selected': { bgcolor: '#334577', color: '#fff' },
        '&.Mui-selected:hover': { bgcolor: '#3e538d' },
        '&.Mui-focusVisible': { outline: '2px solid #aab6ff', outlineOffset: -2 },
      }}>
      <span className="nav-text">{title}</span>{extra}
    </ListItemButton>
  );
  return (
    <Box component="aside" className="sidebar">
      <div className="brand">
        <img className="brand-icon" src="/web/public/favicon.svg" width={43} height={43} alt="" />
        <div><strong>SciFlow</strong><span>研路</span></div>
      </div>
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
        {stages.map(stage => {
          const complete = Boolean(project?.selected[stage.id]);
          const running = job?.stage === stage.id;
          return navigate(stage.id, stage.title, <span role="img"
            className={'dot ' + (running ? 'active' : complete ? 'done' : 'pending')}
            aria-label={running ? '正在运行' : complete ? '已有交接' : '待完成'} />);
        })}
        <div className="side-rule" />
        {navigate('webBoard', '网页设备连接')}
        {navigate('modules', '模块库', caseCount > 0 ? <span className="nav-count">{caseCount}</span> : null)}
        {navigate('settings', '模型连接')}
      </Box>
      <div className="sidebar-bottom"><span className="dot done" aria-hidden="true" />本地工作区<span>{version}</span></div>
    </Box>
  );
}

export function paintWorkspace(parent, { view, content, project, projects, job, version, caseCount }) {
  const complete = Object.keys(project?.selected ?? {}).length;
  const title = stages.find(stage => stage.id === view)?.title ??
    ({ overview: '项目路线', settings: '模型连接', modules: '模块库', knowledge: '本地知识库', team: '命题协作', webBoard: '网页设备连接' })[view] ?? '项目路线';
  paint(parent, <>
    <CssBaseline />
    <Navigation {...{ view, project, projects, job, version, caseCount }} />
    <div className="workspace">
      <AppBar color="inherit" elevation={0} position="static" className="topbar">
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }} className="crumb">
          <Typography component="span" color="text.secondary" variant="body2">工作区</Typography>
          <span aria-hidden="true">›</span>
          <Typography component="span" variant="body2">{title}</Typography>
        </Stack>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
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
      </AppBar>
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
