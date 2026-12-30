# Builds the ready-made iPhone shortcut "Arc SMS". Run on a Mac, from the project folder:
#   python3 scripts/shortcut.py 27 /tmp/a.shortcut && shortcuts sign -m anyone -i /tmp/a.shortcut -o "public/ios27/Arc SMS.shortcut"
# 27 holds the Message automation inside the file. 26 is the plain version, because iOS 26 cannot import an automation.
# "alerts" builds "Arc Alerts" for iOS 27: the same link and the same Sheet, but it listens to the notifications of the bank apps the user picks.
#   python3 scripts/shortcut.py alerts /tmp/a.shortcut && shortcuts sign -m anyone -i /tmp/a.shortcut -o "public/ios27/Arc Alerts.shortcut"
import plistlib,uuid,sys
# A third word is only for tests: the address to send to.
TEST=sys.argv[3] if len(sys.argv)>3 else None
ALERTS=sys.argv[1]=='alerts'; NEW=ALERTS or sys.argv[1]=='27'
U=lambda:str(uuid.uuid4()).upper()
m=U(); 
OBJ='\ufffc'
def tok(d): return {'Value':{'string':OBJ,'attachmentsByRange':{'{0, 1}':d}},'WFSerializationType':'WFTextTokenString'}
inp={'Type':'TriggerOutput','TriggerIdentifier':'WFNotificationTrigger' if ALERTS else 'WFMessageTrigger'} if NEW else {'Type':'ExtensionInput'}
g=U()
r=U(); g0=U()
def att(d): return {'Type':'Variable','Variable':{'Value':d,'WFSerializationType':'WFTextTokenAttachment'}}
res={'OutputUUID':r,'Type':'ActionOutput','OutputName':'If Result'}
def act(i,**p): return {'WFWorkflowActionIdentifier':'is.workflow.actions.'+i,'WFWorkflowActionParameters':p}
PAT=r'(?is)^(?!.*\b\d{3,8}\s+is\s+(the\s+|your\s+|an?\s+)?(otp|one[- ]time\s+password|verification\s+code)\b)(?!.*\b(otp|one[- ]time\s+password|verification\s+code)\b[^\n]{0,60}?(\bis\b|:)\s*\d{3,8}\b)(?=.*\d)(?=.*(\brs\b|\brs\.?\s?\d|\binr|₹|debited|credited|spent|withdrawn|refund|arc test)).+$'
def part(n): return {**inp,'Aggrandizements':[{'Type':'WFPropertyVariableAggrandizement','PropertyName':n}]}
# The first line is written for the script in the Sheet (which wants a money word and a bank word) and tells Arc which app it was.
# Some iPhones leave the name empty, so the app's code goes along in brackets.
HEAD='Arc bank app alert received from '+OBJ+' ['+OBJ+'] at '+OBJ+'\n'
CODE={**inp,'Aggrandizements':[{'Type':'WFPropertyVariableAggrandizement','PropertyName':'App'},{'Type':'WFPropertyVariableAggrandizement','PropertyName':'Bundle Identifier'}]}
NOW={'Type':'CurrentDate','Aggrandizements':[{'Type':'WFDateFormatVariableAggrandizement','WFDateFormatStyle':'Custom','WFDateFormat':'yyyy-MM-dd HH:mm'}]}
def text(s,l): at=[i for i,ch in enumerate(s) if ch==OBJ]; return {'Value':{'string':s,'attachmentsByRange':{'{%d, 1}'%i:d for i,d in zip(at,l)}},'WFSerializationType':'WFTextTokenString'}
# A notification without a payment in it: only the app is sent, so Arc can say that the iPhone hides the text.
SEEN=text('Arc test seen from '+OBJ+' ['+OBJ+'] at '+OBJ,[part('App'),CODE,NOW]) if ALERTS else None
note=text(HEAD+OBJ+'\n'+OBJ+'\n'+OBJ,[part('App'),CODE,NOW,part('Title'),part('Subtitle'),part('Body')])
if ALERTS: PAT=r'(?is)^(?!.*\b\d{3,8}\s+is\s+(the\s+|your\s+|an?\s+)?(otp|one[- ]time\s+password|verification\s+code)\b)(?!.*\b(otp|one[- ]time\s+password|verification\s+code)\b[^\n]{0,60}?(\bis\b|:)\s*\d{3,8}\b)(?=[^\n]*\n.*(\brs\b|\brs\.?\s?\d|\binr|₹)\W*\d)(?=[^\n]*\n.*\b(debit|credit|spent|withdraw|refund|revers|paid|sent|received|payment|transfer|deposit|deduct|charged|declined|failed)).+$|^arc test'
acts=[
 act('comment',WFCommentActionText='Sends payment notifications of the bank apps you pick to your own Google Sheet, where Arc picks them up. For OTPs and notices without an amount only the name of the app is sent, never the text. Run it by hand to send a small test.' if ALERTS else 'Sends bank messages to your own Google Sheet, where Arc picks them up. OTPs and messages without an amount are ignored and never leave this phone. Run it by hand to send a small test.'),
 act('conditional',GroupingIdentifier=g0,WFControlFlowMode=0,WFCondition=100,WFInput=att(inp)),
 act('gettext',UUID=U(),WFTextActionText=note if ALERTS else tok(inp)),
 act('conditional',GroupingIdentifier=g0,WFControlFlowMode=1),
 act('gettext',UUID=U(),WFTextActionText='Arc test 3' if ALERTS else 'Arc test 1'),
 act('conditional',GroupingIdentifier=g0,WFControlFlowMode=2,UUID=r),
 act('text.match',UUID=m,WFMatchTextPattern=PAT,text=tok(res)),
 act('conditional',GroupingIdentifier=g,WFControlFlowMode=0,WFCondition=100,WFInput=att({'OutputUUID':m,'Type':'ActionOutput','OutputName':'Matches'})),
 act('downloadurl',UUID=U(),WFURL=TEST or 'https://script.google.com/',WFHTTPMethod='POST',WFHTTPBodyType='JSON',ShowHeaders=False,WFJSONValues={'Value':{'WFDictionaryFieldValueItems':[{'WFItemType':0,'WFKey':{'Value':{'string':'text'},'WFSerializationType':'WFTextTokenString'},'WFValue':tok(res)}]},'WFSerializationType':'WFDictionaryFieldValue'}),
 act('conditional',GroupingIdentifier=g,WFControlFlowMode=2,UUID=U()),
 act('nothing',UUID=U()),
]
if ALERTS:
 s=U(); url=acts[8]; url['WFWorkflowActionParameters']['WFJSONValues']['Value']['WFDictionaryFieldValueItems'][0]['WFValue']=tok({'OutputUUID':s,'Type':'ActionOutput','OutputName':'If Result'})
 acts[8:10]=[act('gettext',UUID=U(),WFTextActionText=tok(res)),act('conditional',GroupingIdentifier=g,WFControlFlowMode=1),act('gettext',UUID=U(),WFTextActionText=SEEN),act('conditional',GroupingIdentifier=g,WFControlFlowMode=2,UUID=s),url]
wf={'WFWorkflowClientVersion':'2607.0.2','WFWorkflowMinimumClientVersion':900,'WFWorkflowMinimumClientVersionString':'900','WFWorkflowIcon':{'WFWorkflowIconStartColor':463140863,'WFWorkflowIconGlyphNumber':59511},
 'WFWorkflowTypes':['WFWorkflowTypeShowInSearch'],'WFWorkflowInputContentItemClasses':[] if NEW else ['WFStringContentItem','WFRichTextContentItem','WFGenericFileContentItem'],'WFWorkflowOutputContentItemClasses':[],'WFWorkflowHasShortcutInputVariables':not NEW,'WFWorkflowHasOutputFallback':False,
 'WFQuickActionSurfaces':[],'WFWorkflowActions':acts,
 'WFWorkflowImportQuestions':[{'ActionIndex':12 if ALERTS else 8,'Category':'Parameter','ParameterKey':'WFURL','DefaultValue':'','Text':'Paste the link you copied in Arc.' if ALERTS else 'Paste the SMS link you copied in Arc.'}]}
# Nothing in a trigger may be left empty: iOS then says "Configure ... to enable this automation" and it never runs.
def rule(items): return {'Value':{'WFActionParameterFilterPrefix':1,'WFActionParameterFilterTemplates':items,'WFContentPredicateBoundedDate':False},'WFSerializationType':'WFContentPredicateTableTemplate'}
if ALERTS:
 # One line for each bank, because the setup can ask for one app only per line. Both questions come up by themselves while the shortcut is added.
 lines=[(U(),'Choose your HDFC Bank app.'),(U(),'Now choose your Kotak app. With only one bank, choose Google Pay or another app you pay with.')]
 wf['WFWorkflowTriggers']=[{'WFTriggerIdentifier':'WFNotificationTrigger','WFTriggerUUID':u,'WFTriggerSerializedParameters':{'Conditions':rule([])}} for u,_ in lines]
 wf['WFWorkflowImportQuestions']+=[{'Category':'Trigger','ParameterKey':'SelectedApps','Text':q,'TriggerUUID':u} for u,q in lines]
elif NEW:
 # iOS takes one word only, and it has to be one that can be seen: a single space matched everything too, but looked like an empty box that still had to be filled in.
 # The letter a is in every bank message (Bank, a/c, paid, INR ... available). What is not about money is dropped further down, on the phone.
 wf['WFWorkflowTriggers']=[{'WFTriggerIdentifier':'WFMessageTrigger','WFTriggerUUID':U(),'WFTriggerSerializedParameters':{'WFMessageConditions':rule([{'Operator':1,'Property':'Message','Removable':False,'Values':{'Text':'a'}}])}}]
plistlib.dump(wf,open(sys.argv[2],'wb'),fmt=plistlib.FMT_BINARY)
