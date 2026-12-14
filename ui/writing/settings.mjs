import {modelProviders,cooperationModes,roles,ranges} from '../../src/writing/options.mjs';
import {providerNames} from '../../src/flow.mjs';

export function collaborationPanel({data,field,fieldPair,check,card,button,escape}) {
  const value=data.settings.writing;
  const items=Object.entries(cooperationModes);
  const models=modelProviders.map(k=>[k,providerNames[k]]);
  const option=(name,label,choices)=>field(name,label,value[name],{choices});
  const checkbox=(key,text)=>check(key,text,value[key]);
  const amount=(key,label)=>field(key,label+'（'+ranges[key].join('–')+'）',value[key],{type:'number'});
  return '<form id="writing-preferences" class="writing-preferences">'+
    card('写作工作区',checkbox('enabled','在顶部导航显示「写作」')+
      checkbox('allowAuto','允许在已批准的路线内自动交接')+
      checkbox('continuous','默认开启持续模式，按本轮范围继续至作者判断')+
      '<p class="detail">关闭新版入口后仍可使用证据化写作阶段的章节编辑。停用不会删除工作副本与协作历史。</p>')+
    card('角色与连接',option('mode','新任务的协作方式',items)+
      '<p class="detail">本地规则不会调用生成模型。同模型分工按当前项目选择连接，首轮隔离。跨模型复核需要为角色分别指定连接。</p>'+
      checkbox('allowCross','允许预览跨模型路线，每轮单独授权')+
      Object.keys(roles).map(k=>option(k,roles[k],models)).join('')+
      '<p class="detail">本机模型使用当前项目配对的服务。连接不可用时停止，不会自动换服务。'+
      escape(data.settings.ultra.reason)+'</p>'+button('检查模型连接','settingsTab','secondary','models'))+
    card('单轮预算与记录',fieldPair(amount('calls','模型调用次数'),amount('minutes','分钟上限'))+
      fieldPair(amount('input','输入预算'),amount('output','输出预算'))+
      '<p class="detail">以 UTF-8 字节保守估算输入、输出 token，按实际请求和回执累计。服务商的分词与计费可能不同，CLI 不支持限定输出时，在接收后核算。</p>'+
      amount('retention','已结束日志保留天数')+
      '<p class="detail">下次启动时清理到期的已结束任务。保留作者决定和正式版本。材料正文由原始记录读取。</p>')+
    '<div class="settings-submit"><button type="submit" class="btn primary">保存协作设置</button></div></form>';
}
export function collaborationSettings(form) {
  const data=new FormData(form), result={};
  for (const k of ['enabled','allowAuto','continuous','allowCross']) result[k]=data.has(k);
  for (const k of ['mode',...Object.keys(roles)]) result[k]=data.get(k);
  for (const k of Object.keys(ranges)) result[k]=Number(data.get(k));
  return result;
}
export function readingSettings(prefs) {
  const pick=(key,label,values)=>'<label>'+label+'<select data-display="'+key+'">'+
    values.map(([id,title])=>'<option value="'+id+'"'+(prefs[key]===id?' selected':'')+'>'+title+'</option>').join('')+'</select></label>';
  return '<details class="writing-display"><summary>写作排版与功能动效</summary>'+
    '<div class="w-display-grid">'+pick('textSize','正文字号',[16,17,18,19,20].map(n=>[n,n+' px']))+
    pick('lineHeight','行距',[1.7,1.8,1.9,1.95,2].map(n=>[n,String(n)]))+
    pick('feedback','功能动效',[['system','跟随系统'],['reduced','简化'],['off','关闭']])+
    '<label class="check"><input type="checkbox" data-display="focus"'+(prefs.focus?' checked':'')+'>写作专注模式</label></div>'+
    '<p class="detail">点击下方控件试播。仅演示反馈，不调用模型或执行任务。</p><div data-action-slot="trials"></div></details>';
}
