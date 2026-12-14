import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { CacheProvider } from '@emotion/react';
import createCache from '@emotion/cache';
import Alert from '@mui/material/Alert';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { paths } from './glyphs.mjs';
import CssBaseline from '@mui/material/CssBaseline';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import ListItemButton from '@mui/material/ListItemButton';
import Paper from '@mui/material/Paper';
import { islandMarkup } from './island-widget.mjs';
import Typography from '@mui/material/Typography';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { stages } from '../src/flow.mjs';
import { ActionButton, PanelActions } from './writing/ActionButton.jsx';
import { Workspace } from './writing/Workspace.jsx';

const font = '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", "HarmonyOS Sans SC Black", sans-serif';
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
    fontWeightLight: 350,
    fontWeightRegular: 400,
    fontWeightMedium: 550,
    fontWeightBold: 700,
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

function Icon({name, size=18}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true"
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

const navGlyphs = {
  topic:'search', method:'flask', figure:'plot', writing:'pen', review:'review', archive:'box',
  manuscript:'pen',conversation:'chat', route:'route', library:'folder', innovation:'search', learning:'book',
  knowledge:'book', settings:'settings', modules:'layers', overview:'grid', webBoard:'screen', team:'branch',
};
function ToolButton({label,icon,action,id,className='',children, ...props}) {
  return <button type="button" className={'sf-tool '+className} title={label} aria-label={label} data-do={action} data-id={id}
    {...props}><Icon name={icon}/>{children}</button>;
}

function Navigation({ view, project:p, projects, job, version, ui }) {
  const [closed, setClosed] = React.useState(false);
  const active = view === 'manuscript' ? 'writing' : view === 'conversation' ? ui.chatStage || p?.sessions.at(-1)?.stage || 'topic' : view;
  const navigate = (id, title, extra = null, icon = navGlyphs[id], action = 'navigate') => (
    <ListItemButton key={id} component="button" type="button" aria-label={title} title={title}
      role={undefined} selected={active === id} aria-current={active === id ? 'page' : undefined}
      data-do={action} data-id={id} className="nav-item">
      <Icon name={icon}/><span className="nav-text">{title}</span>{extra}
    </ListItemButton>
  );
  const done=Object.keys(p?.selected||{}).length;
  const count=p?.clips?.filter(x=>x.status!=='withdrawn').length;
  const subtitle = p?.demo ? '教学示例' : '本机项目';
  return (
    <Box component="aside" className="sidebar" aria-label="研究导航">
      {p ? <div className="project-switch" title={p.name}>
        <span className="project-symbol"><Icon name="folder" size={22}/></span>
        <div className="project-label"><b>{p.name}</b><span>{subtitle} · {done} / 6 阶段</span></div><Icon name="down" size={16}/>
        <select key={p.id} id="project-choice" aria-label="切换研究项目" data-change="project" defaultValue={p.id}>
          {projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </div> : <ToolButton icon="folder" label="新建研究项目" action="new" className="new-project"><b>新建研究项目</b></ToolButton>}
      <Box component="nav" className="side-nav" aria-label="科研工作流">
        {p && <ToolButton icon="bulb" id="new" label="探索创新点" action="labStudy" className="nav-start">
          <span className="nav-text">探索创新点</span><Icon name="plus"/>
        </ToolButton>}
        {!p && navigate('overview','开始研究')}
        {p && <><button type="button" className="nav-label" onClick={()=>setClosed(!closed)} aria-expanded={!closed}>
          研究阶段<Icon name={closed?'right':'down'} size={15}/></button>
          <div className={'nav-stages'+(closed?' stages-folded':'')}><div>
            {stages.map(stage => {
              const complete = Boolean(p.selected[stage.id]);
              const running = job?.stage === stage.id;
              return navigate(stage.id, stage.title, <span role="img"
                className={'dot ' + (running ? 'active' : complete ? 'done' : 'pending')}
                aria-label={running ? '正在运行' : complete ? '已有交接' : '待完成'} />);
            })}
          </div></div></>}
        <div className="side-rule" />
        <div className="nav-label">项目工具</div>
        {p && <>
          {navigate('clips','保留夹',count?<span className="nav-count">{count}</span>:null,'clip','labClips')}
          {navigate('innovation','查新与可行性')}
          {p.reference && navigate('reference','算例复现',null,'plot')}
          {navigate('learning','我的学习')}
        </>}
        <details className="more-tools" open={['knowledge','modules','webBoard','team','overview'].includes(view)}>
          <summary aria-label="更多工具" title="更多工具"><Icon name="more"/><span>更多工具</span><Icon name="down" size={15}/></summary>
          <div className="tool-submenu">
            {p && navigate('overview','交接历史')}
            {navigate('team','命题协作')}
            {navigate('knowledge','本地知识库')}
            {navigate('webBoard','网页设备连接')}
            {navigate('modules','模块与技能')}
          </div>
        </details>
      </Box>
      <div className="sidebar-footer">{navigate('settings','设置与外观')}
        <div className="sidebar-bottom">
          <span className="owner-symbol">{p?.actor?.slice(0,1)||'研'}</span>
          <div><strong>{p?.actor||'研究者'}</strong><small>{p?subtitle:'本地工作区'} · {version}</small></div>
          <span className="dot done" title="本地工作区" />
        </div>
      </div>
    </Box>
  );
}

export function paintWorkspace(parent, { view, content, project, projects, job, version, ui, island, drawer, ctx, settings }) {
  const complete = Object.keys(project?.selected ?? {}).length;
  const enabled=settings.writing.enabled;
  const writing=view==='manuscript' && project && enabled;
  const mainTabs = [['conversation','研讨'], ...(enabled?[['manuscript','写作']]:[]), ['route','路线'], ['library','成果']];
  const folded=writing ? ui.writerFolded!==false : ui.folded===true;
  parent.classList.toggle('folded',folded);
  parent.classList.toggle('with-manuscript',!!writing);
  parent.classList.toggle('has-drawer',!!drawer);
  paint(parent, <>
    <CssBaseline />
    <AppBar component="header" color="inherit" elevation={0} position="static" className="topbar">
      <div className="title-origin">
        <WindowControls />
        <div className="brand">
          <img className="brand-icon" src="/web/public/sciflow-pigeon.png" width={36} height={36} alt="" />
          <strong>SciFlow</strong><span>研路</span>
        </div>
        <ToolButton icon="fold" label={folded?'展开侧栏':'折叠侧栏'} action="labFold" aria-expanded={!folded}/>
      </div>
      {project && <nav className="surface-tabs" aria-label="主工作区">
        {mainTabs.map(([id,title])=><ToolButton key={id} icon={navGlyphs[id]} label={title} aria-current={view===id?'page':undefined}
          action="navigate" id={id}><span>{title}</span></ToolButton>)}
      </nav>}
      <div className="title-island" dangerouslySetInnerHTML={{__html:islandMarkup(island,!!ui.islandOpen)}}/>
      <div className="sf-toolbar">
        {project && enabled && <div className="sf-modes">
          <ActionButton kind="ultra" disabled={!settings.ultra.available} title={settings.ultra.reason} selected={false}/>
          <ActionButton kind="continuous" data-do="toggleContinuous" selected={settings.writing.continuous}
            disabled={!settings.writing.allowAuto || !!job} title={settings.writing.allowAuto?
              '持续模式 · 在写作授权范围内继续到作者判断，下一轮生效':'在 AI 协作设置中允许自动交接后可用'}/>
        </div>}
        {project && (job ?
          <ToolButton icon="pause" label="停止运行" action="stop" disabled={job.stopping}/> :
          <ToolButton icon="play" label={complete===6?'检查流程':'自动推进'} action="auto" className="sf-auto">
            <span>{complete===6?'检查流程':'自动推进'}</span>
          </ToolButton>)}
        <ToolButton icon="plus" label="新建项目" action="new" />
        <span className="tool-divider"/>
        <ToolButton icon={document.documentElement.dataset.scheme==='dark'?'sun':'moon'} label="切换浅色与深色" action="labScheme"/>
        <ToolButton icon="settings" label="设置" action="navigate" id="settings"/>
        {project && <ToolButton icon="dock" label={drawer?'收起详情':'打开保留夹'} action="labDrawer" aria-expanded={!!drawer}/>}
        <ToolButton icon="window" label="在新窗口打开" action="openWindow" id={view}/>
      </div>
    </AppBar>
    <Navigation {...{ view, project, projects, job, version, ui }} />
    <div className="workspace" data-view={view}>
      {job && !writing && <Paper square elevation={0} role="status" className="jobbar">
        <LinearProgress aria-label="正在执行" />
        <div><strong>{job.text}</strong><span>{stages.find(stage => stage.id === job.stage)?.title || '本地控制台'}</span></div>
      </Paper>}
      <Box key="workspace-main" component="main" className="main" id="main" tabIndex={-1}>
        {project && enabled && ui.openWriter===project.id &&
          <Workspace key={project.id} project={project} ctx={ctx} visible={!!writing} settings={settings}
            job={job} target={ui.writeTarget} research={ctx.data.research}/>}
        {!writing && <React.Fragment key="panels">
          <div className="page-content" dangerouslySetInnerHTML={{ __html: content }} />
          <PanelActions content={content} job={job} project={project}/>
        </React.Fragment>}
      </Box>
    </div>
    {drawer && <aside className="inspector" aria-label="查看研究资料" dangerouslySetInnerHTML={{__html:drawer}}/>}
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
