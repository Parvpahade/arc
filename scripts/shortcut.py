# Builds the ready-made iPhone shortcut "Arc SMS". Run on a Mac, from the project folder:
#   python3 scripts/shortcut.py 27 /tmp/a.shortcut && shortcuts sign -m anyone -i /tmp/a.shortcut -o "public/ios27/Arc SMS.shortcut"
# 27 holds the Message automation inside the file. 26 is the plain version, because iOS 26 cannot import an automation.
import plistlib,uuid,sys
NEW=sys.argv[1]=='27'
U=lambda:str(uuid.uuid4()).upper()
m=U(); 
OBJ='\ufffc'
def tok(d): return {'Value':{'string':OBJ,'attachmentsByRange':{'{0, 1}':d}},'WFSerializationType':'WFTextTokenString'}
inp={'Type':'TriggerOutput','TriggerIdentifier':'WFMessageTrigger'} if NEW else {'Type':'ExtensionInput'}
g=U()
r=U(); g0=U()
def att(d): return {'Type':'Variable','Variable':{'Value':d,'WFSerializationType':'WFTextTokenAttachment'}}
res={'OutputUUID':r,'Type':'ActionOutput','OutputName':'If Result'}
def act(i,**p): return {'WFWorkflowActionIdentifier':'is.workflow.actions.'+i,'WFWorkflowActionParameters':p}
PAT=r'(?is)^(?!.*\b\d{3,8}\s+is\s+(the\s+|your\s+|an?\s+)?(otp|one[- ]time\s+password|verification\s+code)\b)(?!.*\b(otp|one[- ]time\s+password|verification\s+code)\b[^\n]{0,60}?(\bis\b|:)\s*\d{3,8}\b)(?=.*\d)(?=.*(\brs\b|\brs\.?\s?\d|\binr|₹|debited|credited|spent|withdrawn|refund|arc test)).+$'
acts=[
 act('comment',WFCommentActionText='Sends bank messages to your own Google Sheet, where Arc picks them up. OTPs and messages without an amount are ignored and never leave this phone. Run it by hand to send a small test.'),
 act('conditional',GroupingIdentifier=g0,WFControlFlowMode=0,WFCondition=100,WFInput=att(inp)),
 act('gettext',UUID=U(),WFTextActionText=tok(inp)),
 act('conditional',GroupingIdentifier=g0,WFControlFlowMode=1),
 act('gettext',UUID=U(),WFTextActionText='Arc test 1'),
 act('conditional',GroupingIdentifier=g0,WFControlFlowMode=2,UUID=r),
 act('text.match',UUID=m,WFMatchTextPattern=PAT,text=tok(res)),
 act('conditional',GroupingIdentifier=g,WFControlFlowMode=0,WFCondition=100,WFInput=att({'OutputUUID':m,'Type':'ActionOutput','OutputName':'Matches'})),
 act('downloadurl',UUID=U(),WFURL='https://script.google.com/',WFHTTPMethod='POST',WFHTTPBodyType='JSON',ShowHeaders=False,WFJSONValues={'Value':{'WFDictionaryFieldValueItems':[{'WFItemType':0,'WFKey':{'Value':{'string':'text'},'WFSerializationType':'WFTextTokenString'},'WFValue':tok(res)}]},'WFSerializationType':'WFDictionaryFieldValue'}),
 act('conditional',GroupingIdentifier=g,WFControlFlowMode=2,UUID=U()),
 act('nothing',UUID=U()),
]
wf={'WFWorkflowClientVersion':'2607.0.2','WFWorkflowMinimumClientVersion':900,'WFWorkflowMinimumClientVersionString':'900','WFWorkflowIcon':{'WFWorkflowIconStartColor':463140863,'WFWorkflowIconGlyphNumber':59511},
 'WFWorkflowTypes':[],'WFWorkflowInputContentItemClasses':[] if NEW else ['WFStringContentItem','WFRichTextContentItem','WFGenericFileContentItem'],'WFWorkflowOutputContentItemClasses':[],'WFWorkflowHasShortcutInputVariables':not NEW,'WFWorkflowHasOutputFallback':False,
 'WFQuickActionSurfaces':[],'WFWorkflowActions':acts,
 'WFWorkflowImportQuestions':[{'ActionIndex':8,'Category':'Parameter','ParameterKey':'WFURL','DefaultValue':'','Text':'Paste the SMS link you copied in Arc.'}]}
if NEW: wf['WFWorkflowTriggers']=[{'WFTriggerIdentifier':'WFMessageTrigger','WFTriggerUUID':U(),'WFTriggerSerializedParameters':{'WFMessageConditions':{'Value':{'WFActionParameterFilterPrefix':1,'WFActionParameterFilterTemplates':[{'Operator':1,'Property':'Message','Removable':False,'Values':{'Text':' '}}],'WFContentPredicateBoundedDate':False},'WFSerializationType':'WFContentPredicateTableTemplate'}}}]
plistlib.dump(wf,open(sys.argv[2],'wb'),fmt=plistlib.FMT_BINARY)
