export type UiLanguage = 'en' | 'hi' | 'mr';

export type MessageKey =
  | 'app.name'
  | 'app.tagline'
  | 'nav.home'
  | 'nav.work'
  | 'nav.settings'
  | 'loading'
  | 'error.title'
  | 'error.retry'
  | 'error.apiFallback'
  | 'home.greeting'
  | 'home.speakHint'
  | 'home.todaysJobs'
  | 'home.noJobsToday'
  | 'home.pendingPayments'
  | 'home.customersOwe'
  | 'home.allPaid'
  | 'home.exampleCommands'
  | 'home.example1'
  | 'home.example2'
  | 'home.example3'
  | 'home.example4'
  | 'home.example5'
  | 'home.tapJobHint'
  | 'home.viewOutstanding'
  | 'work.tabJobs'
  | 'work.tabCustomers'
  | 'work.filterUpcoming'
  | 'work.filterCompleted'
  | 'work.filterAll'
  | 'settings.title'
  | 'settings.subtitle'
  | 'settings.uiLanguage'
  | 'settings.uiLanguageHint'
  | 'settings.spokenLanguage'
  | 'settings.spokenLanguageHint'
  | 'settings.responseLanguage'
  | 'settings.responseLanguageHint'
  | 'settings.businessName'
  | 'settings.ownerName'
  | 'settings.businessType'
  | 'settings.phone'
  | 'settings.tts'
  | 'settings.save'
  | 'settings.saving'
  | 'settings.saved'
  | 'settings.resetDemo'
  | 'settings.resetting'
  | 'settings.resetHint'
  | 'voice.tapToSpeak'
  | 'voice.listening'
  | 'voice.listeningPauseHint'
  | 'voice.processing'
  | 'voice.transcriptLabel'
  | 'voice.understand'
  | 'voice.clear'
  | 'voice.cancel'
  | 'voice.confirmSave'
  | 'voice.reply'
  | 'voice.examples'
  | 'voice.noSpeech'
  | 'voice.typeFallback'
  | 'voice.reviewBeforeSave'
  | 'voice.currentValue'
  | 'voice.proposedValue'
  | 'voice.fieldLabel'
  | 'voice.originalTranscript'
  | 'voice.nlpNormalized'
  | 'voice.nlpHint'
  | 'voice.clarificationTitle'
  | 'voice.draftTitle'
  | 'voice.draftHint'
  | 'voice.draftCancel'
  | 'voice.draftSaveJob'
  | 'voice.draftMissingLabel'
  | 'voice.sttErrorTitle'
  | 'voice.nlpErrorTitle'
  | 'voice.speakResponse'
  | 'voice.micStart'
  | 'voice.micStop'
  | 'voice.confirmJob'
  | 'voice.validationMissing'
  | 'voice.customer'
  | 'voice.service'
  | 'voice.estimatedCost'
  | 'voice.appointment'
  | 'voice.appointmentIstHint'
  | 'voice.appointmentPreview'
  | 'voice.appointmentVoiceHint'
  | 'voice.appointmentEmpty'
  | 'voice.appointmentQuick'
  | 'voice.pickDate'
  | 'voice.pickTime'
  | 'voice.slotTodayMorning'
  | 'voice.slotTodayAfternoon'
  | 'voice.slotTomorrowMorning'
  | 'voice.slotTomorrowAfternoon'
  | 'voice.notScheduled'
  | 'voice.newStatus'
  | 'voice.amountReceived'
  | 'voice.paymentMethod'
  | 'voice.phone'
  | 'voice.placeholder'
  | 'voice.error.micDenied'
  | 'voice.error.noSpeech'
  | 'voice.error.langUnsupported'
  | 'voice.error.generic'
  | 'voice.error.startMic'
  | 'voice.error.interpret'
  | 'voice.error.save'
  | 'voice.browserUnsupported.title'
  | 'voice.browserUnsupported.body'
  | 'voice.cancelledNotice'
  | 'voice.liveRecords'
  | 'voice.recentHistory'
  | 'voice.noPhone'
  | 'voice.dueSuffix'
  | 'voice.demo.addJob'
  | 'voice.demo.complete'
  | 'voice.demo.payment'
  | 'voice.demo.balance'
  | 'voice.demo.pending'
  | 'voice.demo.addJob.cmd'
  | 'voice.demo.complete.cmd'
  | 'voice.demo.payment.cmd'
  | 'voice.demo.balance.cmd'
  | 'voice.demo.pending.cmd'
  | 'voice.conversation.cancel'
  | 'voice.conversation.you'
  | 'voice.conversation.hint'
  | 'voice.conversation.listening'
  | 'voice.conversation.placeholder'
  | 'voice.conversation.tapRow'
  | 'voice.sendAnswer'
  | 'voice.chat.speaking'
  | 'voice.chat.waiting'
  | 'voice.chat.noCatch'
  | 'voice.chat.notApproval'
  | 'voice.chat.retry'
  | 'voice.chat.you'
  | 'voice.chat.assistant'
  | 'voice.chat.messageLabel'
  | 'voice.chat.autoOn'
  | 'voice.chat.autoOff'
  | 'voice.chat.heard'
  | 'voice.chat.confirmHint'
  | 'voice.chat.jobReviewHint'
  | 'customers.search'
  | 'customers.add'
  | 'customers.noMatch'
  | 'customers.viewHistory'
  | 'customers.jobs'
  | 'customers.due'
  | 'customers.paidLabel'
  | 'customers.addTitle'
  | 'customers.editTitle'
  | 'customers.nameLabel'
  | 'customers.phoneLabel'
  | 'customers.addressLabel'
  | 'customers.notesLabel'
  | 'customers.nameRequired'
  | 'customers.saveError'
  | 'customers.namePlaceholder'
  | 'customers.addressPlaceholder'
  | 'customers.notesPlaceholder'
  | 'customers.noPhone'
  | 'customers.addedOn'
  | 'customers.loadingDetail'
  | 'customers.detail.totalBilled'
  | 'customers.detail.paid'
  | 'customers.detail.outstanding'
  | 'customers.detail.jobsTitle'
  | 'customers.detail.noJobs'
  | 'customers.detail.paymentsTitle'
  | 'customers.detail.noPayments'
  | 'customers.detail.balance'
  | 'customers.detail.notesPrefix'
  | 'customers.filterOutstanding'
  | 'customers.filterAllBalances'
  | 'customers.recordPayment'
  | 'customers.paymentSuccess'
  | 'jobs.search'
  | 'jobs.newJob'
  | 'jobs.noMatch'
  | 'jobs.paid'
  | 'jobs.due'
  | 'jobs.createTitle'
  | 'jobs.editTitle'
  | 'jobs.customerLabel'
  | 'jobs.serviceLabel'
  | 'jobs.appointmentLabel'
  | 'jobs.estimatedLabel'
  | 'jobs.finalLabel'
  | 'jobs.statusLabel'
  | 'jobs.descriptionLabel'
  | 'jobs.customerRequired'
  | 'jobs.saveError'
  | 'jobs.servicePlaceholder'
  | 'jobs.finalPlaceholder'
  | 'jobs.descriptionPlaceholder'
  | 'jobs.updateStatusAria'
  | 'jobs.editJob'
  | 'jobs.deleteJob'
  | 'jobs.deleteConfirm'
  | 'jobs.deleteError'
  | 'jobSheet.deleteJob'
  | 'status.New'
  | 'status.Scheduled'
  | 'status.In Progress'
  | 'status.Completed'
  | 'status.Cancelled'
  | 'payment.Paid'
  | 'payment.Partially Paid'
  | 'payment.Unpaid'
  | 'paymentMethod.Cash'
  | 'paymentMethod.UPI'
  | 'paymentMethod.Card'
  | 'paymentMethod.Bank Transfer'
  | 'common.all'
  | 'common.cancel'
  | 'common.save'
  | 'common.saving'
  | 'common.close'
  | 'common.edit'
  | 'common.delete'
  | 'format.notScheduled'
  | 'format.dateDash'
  | 'header.pending'
  | 'jobSheet.appointment'
  | 'jobSheet.status'
  | 'jobSheet.recordPayment'
  | 'jobSheet.amountPlaceholder'
  | 'jobSheet.partialHint'
  | 'jobSheet.savePayment'
  | 'jobSheet.saved'
  | 'jobSheet.paymentRecorded'
  | 'jobSheet.invalidAmount'
  | 'jobSheet.paymentError';

function buildMessages(
  overrides: Partial<Record<MessageKey, string>>,
  base: Record<MessageKey, string>
): Record<MessageKey, string> {
  return { ...base, ...overrides } as Record<MessageKey, string>;
}

const enBase: Record<MessageKey, string> = {
  'app.name': 'RepairSaathi',
  'app.tagline': 'Your friendly business helper',
  'nav.home': 'Home',
  'nav.work': 'Work',
  'nav.settings': 'Settings',
  loading: 'Loading RepairSaathi...',
  'error.title': 'Cannot connect to RepairSaathi',
  'error.retry': 'Try again',
  'error.apiFallback': 'Server did not respond.',
  'home.greeting': 'Hello! What work is on today? Just speak — I will help you.',
  'home.speakHint': 'Tap the mic and speak naturally in Hindi, Hinglish, Marathi or English.',
  'home.todaysJobs': "Today's work",
  'home.noJobsToday': 'No jobs scheduled for today.',
  'home.pendingPayments': 'Pending payments',
  'home.customersOwe': '{count} customers — {amount} due',
  'home.allPaid': 'All caught up — no pending dues.',
  'home.exampleCommands': 'Try saying',
  'home.example1': 'Add a new AC repair job for Rahul.',
  'home.example2': "Show me all of today's jobs.",
  'home.example3': "Rahul's job is completed.",
  'home.example4': 'Rahul paid 500 rupees.',
  'home.example5': 'Which customers have pending payments?',
  'home.tapJobHint': 'Tap a job to update status, time, or record payment.',
  'home.viewOutstanding': 'View customers with dues',
  'work.tabJobs': 'Jobs',
  'work.tabCustomers': 'Customers',
  'work.filterUpcoming': 'Upcoming',
  'work.filterCompleted': 'Done',
  'work.filterAll': 'All',
  'settings.title': 'Settings',
  'settings.subtitle': 'Languages and your shop details.',
  'settings.uiLanguage': 'App language',
  'settings.uiLanguageHint': 'Changes menus, buttons and labels on screen.',
  'settings.spokenLanguage': 'When you speak',
  'settings.spokenLanguageHint': 'Language the microphone listens for.',
  'settings.responseLanguage': 'Assistant replies',
  'settings.responseLanguageHint': 'Language for spoken and written answers.',
  'settings.businessName': 'Business name',
  'settings.ownerName': 'Your name',
  'settings.businessType': 'Type of work',
  'settings.phone': 'Phone number',
  'settings.tts': 'Speak assistant replies aloud',
  'settings.save': 'Save',
  'settings.saving': 'Saving...',
  'settings.saved': 'Saved successfully.',
  'settings.resetDemo': 'Reset demo data',
  'settings.resetting': 'Resetting...',
  'settings.resetHint': 'Restores sample customers and jobs for a clean demo.',
  'voice.tapToSpeak': 'Tap microphone to speak',
  'voice.listening': 'Listening…',
  'voice.listeningPauseHint': 'Still listening — short pauses are fine. Your full message is sent after you stop speaking. Tap stop to edit before send.',
  'voice.processing': 'Understanding...',
  'voice.transcriptLabel': 'What you said (you can edit)',
  'voice.understand': 'Go',
  'voice.clear': 'Clear',
  'voice.cancel': 'Cancel',
  'voice.confirmSave': 'Confirm & save',
  'voice.reply': 'RepairSaathi says',
  'voice.examples': 'Quick examples (tap to try)',
  'voice.noSpeech': 'Please speak or type something first.',
  'voice.typeFallback': 'Type or tap an example below',
  'voice.reviewBeforeSave': 'Check before saving',
  'voice.currentValue': 'Current',
  'voice.proposedValue': 'Proposed',
  'voice.fieldLabel': 'Field',
  'voice.originalTranscript': 'Original speech',
  'voice.nlpNormalized': 'How we interpreted it (you can edit above)',
  'voice.nlpHint': 'Fix the text box if speech recognition was wrong; fields below are from intent parsing.',
  'voice.clarificationTitle': 'Need one more detail',
  'voice.draftTitle': 'Job in progress',
  'voice.draftHint':
    'Details below are saved — fix any field here, or say the missing info. Tap Save job when ready.',
  'voice.draftCancel': 'Cancel draft',
  'voice.draftSaveJob': 'Save job',
  'voice.draftMissingLabel': 'Still needed',
  'voice.sttErrorTitle': 'Speech recognition',
  'voice.nlpErrorTitle': 'Understanding your command',
  'voice.speakResponse': 'Speak response',
  'voice.micStart': 'Start voice command',
  'voice.micStop': 'Stop recording',
  'voice.confirmJob': 'Job / service',
  'voice.validationMissing': 'Please fill customer and service before saving.',
  'voice.customer': 'Customer',
  'voice.service': 'Work / service',
  'voice.estimatedCost': 'Estimate (₹)',
  'voice.appointment': 'Appointment',
  'voice.appointmentIstHint': 'IST',
  'voice.appointmentPreview': 'Will save as',
  'voice.appointmentVoiceHint': 'From your voice',
  'voice.appointmentEmpty': 'Pick a date and time, or tap a quick slot.',
  'voice.appointmentQuick': 'Quick slots',
  'voice.pickDate': 'Date',
  'voice.pickTime': 'Time',
  'voice.slotTodayMorning': 'Today 10 AM',
  'voice.slotTodayAfternoon': 'Today 2 PM',
  'voice.slotTomorrowMorning': 'Tomorrow 10 AM',
  'voice.slotTomorrowAfternoon': 'Tomorrow 2 PM',
  'voice.notScheduled': 'Not set',
  'voice.newStatus': 'Status',
  'voice.amountReceived': 'Amount (₹)',
  'voice.paymentMethod': 'How paid',
  'voice.phone': 'Phone',
  'voice.placeholder': 'Example: Add an AC repair job for Rahul. Estimate 1500 rupees.',
  'voice.error.micDenied':
    'Microphone blocked. Allow mic access in your browser, or type below.',
  'voice.error.noSpeech': 'No speech heard. Tap the mic and speak clearly, or type below.',
  'voice.error.langUnsupported': 'This language is not supported here. Try Hinglish or type below.',
  'voice.error.generic': 'Voice error ({code}). You can edit or type below.',
  'voice.error.startMic': 'Could not start microphone. Check permissions or use text below.',
  'voice.error.interpret': 'Could not understand. Try again or edit the text.',
  'voice.error.save': 'Could not save. Please try again.',
  'voice.browserUnsupported.title': 'Live mic not available in this browser',
  'voice.browserUnsupported.body':
    'Use Chrome or Edge on phone or computer for Hindi/Marathi mic, or type your command below.',
  'voice.cancelledNotice': 'Cancelled. Nothing was saved.',
  'voice.liveRecords': 'From your records',
  'voice.recentHistory': 'Recent voice chats',
  'voice.noPhone': 'No phone',
  'voice.dueSuffix': 'due',
  'voice.demo.addJob': 'Add a job',
  'voice.demo.complete': 'Mark complete',
  'voice.demo.payment': 'Record payment',
  'voice.demo.balance': 'Check balance',
  'voice.demo.pending': 'Who owes money?',
  'voice.conversation.cancel': 'Cancel',
  'voice.conversation.you': 'You',
  'voice.conversation.hint': 'After a question, the microphone turns on when RepairSaathi finishes speaking. You can also type and press Enter.',
  'voice.conversation.listening': 'Listening… your answer is sent when you finish speaking.',
  'voice.conversation.placeholder': 'Type the answer',
  'voice.conversation.tapRow': 'Tap a row or say the customer name',
  'voice.sendAnswer': 'Send',
  'voice.chat.speaking': 'RepairSaathi is speaking…',
  'voice.chat.waiting': 'Your turn — speak or type the answer',
  'voice.chat.noCatch': "I didn't catch that. Please try again, or type your answer.",
  'voice.chat.notApproval': 'That was not a clear yes or no. Use Confirm or Cancel. Nothing was saved.',
  'voice.chat.retry': 'Listen again',
  'voice.chat.you': 'You',
  'voice.chat.assistant': 'RepairSaathi',
  'voice.chat.messageLabel': 'Message (you can edit)',
  'voice.chat.autoOn': 'Auto-listen on',
  'voice.chat.autoOff': 'Auto-listen off',
  'voice.chat.heard': 'Heard',
  'voice.chat.confirmHint': 'Tap the mic and say “yes confirm” or “no cancel”, or use the buttons. Nothing is saved until you confirm.',
  'voice.chat.jobReviewHint':
    'Review the fields below. Say what to change (name, service, phone, appointment, estimate) or say “save” when ready. Manual edits also work.',
  'voice.demo.addJob.cmd':
    'Add an AC repair job for Rahul. Tomorrow morning 11 AM appointment. Estimate 1500 rupees.',
  'voice.demo.complete.cmd': 'Rahul work is complete.',
  'voice.demo.payment.cmd': 'Rahul paid 500 rupees.',
  'voice.demo.balance.cmd': 'How much payment is pending for Rahul?',
  'voice.demo.pending.cmd': 'How many customers still have pending payment?',
  'customers.search': 'Search customer...',
  'customers.add': 'Add customer',
  'customers.noMatch': 'No customers found.',
  'customers.viewHistory': 'Details',
  'customers.jobs': 'jobs',
  'customers.due': 'due',
  'customers.paidLabel': 'received',
  'customers.addTitle': 'New customer',
  'customers.editTitle': 'Edit customer',
  'customers.nameLabel': 'Full name *',
  'customers.phoneLabel': 'Phone',
  'customers.addressLabel': 'Address',
  'customers.notesLabel': 'Notes',
  'customers.nameRequired': 'Name is required.',
  'customers.saveError': 'Could not save customer.',
  'customers.namePlaceholder': 'e.g. Rahul Sharma',
  'customers.addressPlaceholder': 'Flat, building, area',
  'customers.notesPlaceholder': 'Appliance type, visit notes...',
  'customers.noPhone': 'No phone',
  'customers.addedOn': 'Added {date}',
  'customers.loadingDetail': 'Loading...',
  'customers.detail.totalBilled': 'Total billed',
  'customers.detail.paid': 'Received',
  'customers.detail.outstanding': 'Pending',
  'customers.detail.jobsTitle': 'Jobs ({count})',
  'customers.detail.noJobs': 'No jobs yet.',
  'customers.detail.paymentsTitle': 'Payments ({count})',
  'customers.detail.noPayments': 'No payments yet.',
  'customers.detail.balance': 'Balance: {amount}',
  'customers.detail.notesPrefix': 'Notes:',
  'customers.filterOutstanding': 'Outstanding only',
  'customers.filterAllBalances': 'All customers',
  'customers.recordPayment': 'Record payment',
  'customers.paymentSuccess': 'Recorded {amount}. Balance now {balance}.',
  'jobs.search': 'Search job...',
  'jobs.newJob': 'Add job',
  'jobs.noMatch': 'No jobs found.',
  'jobs.paid': 'Paid',
  'jobs.due': 'Due',
  'jobs.createTitle': 'New job',
  'jobs.editTitle': 'Edit job',
  'jobs.customerLabel': 'Customer *',
  'jobs.serviceLabel': 'Service *',
  'jobs.appointmentLabel': 'Date & time',
  'jobs.estimatedLabel': 'Estimate (₹)',
  'jobs.finalLabel': 'Final amount (₹)',
  'jobs.statusLabel': 'Status',
  'jobs.descriptionLabel': 'Details',
  'jobs.customerRequired': 'Pick a customer and enter the service.',
  'jobs.saveError': 'Could not save job.',
  'jobs.servicePlaceholder': 'e.g. AC repair, pipe leakage',
  'jobs.finalPlaceholder': 'Same as estimate',
  'jobs.descriptionPlaceholder': 'Parts, problem description...',
  'jobs.updateStatusAria': 'Change job status',
  'jobs.editJob': 'Edit job',
  'jobs.deleteJob': 'Delete job',
  'jobs.deleteConfirm':
    'Delete this job for {customer} — {service}? This cannot be undone. Any payments already recorded will stay on the customer.',
  'jobs.deleteError': 'Could not delete job.',
  'jobSheet.deleteJob': 'Delete this job',
  'status.New': 'New',
  'status.Scheduled': 'Scheduled',
  'status.In Progress': 'In progress',
  'status.Completed': 'Completed',
  'status.Cancelled': 'Cancelled',
  'payment.Paid': 'Paid',
  'payment.Partially Paid': 'Part paid',
  'payment.Unpaid': 'Unpaid',
  'paymentMethod.Cash': 'Cash',
  'paymentMethod.UPI': 'UPI',
  'paymentMethod.Card': 'Card',
  'paymentMethod.Bank Transfer': 'Bank transfer',
  'common.all': 'All',
  'common.cancel': 'Cancel',
  'common.save': 'Save',
  'common.saving': 'Saving...',
  'common.close': 'Close',
  'common.edit': 'Edit',
  'common.delete': 'Delete',
  'format.notScheduled': 'Not scheduled',
  'format.dateDash': '—',
  'header.pending': 'Due',
  'jobSheet.appointment': 'Appointment',
  'jobSheet.status': 'Work status',
  'jobSheet.recordPayment': 'Record payment',
  'jobSheet.amountPlaceholder': 'Full or partial amount',
  'jobSheet.partialHint': 'You can enter less than the full balance.',
  'jobSheet.savePayment': 'Save payment',
  'jobSheet.saved': 'Job updated.',
  'jobSheet.paymentRecorded': 'Received {amount}. Customer balance: {balance}.',
  'jobSheet.invalidAmount': 'Enter a valid amount.',
  'jobSheet.paymentError': 'Could not record payment.',
};

const hiBase = buildMessages(
  {
    'app.name': 'रिपेयरसाथी',
    'app.tagline': 'आपका साथी — काम आसान',
    'nav.home': 'होम',
    'nav.work': 'काम',
    'nav.settings': 'सेटिंग',
    loading: 'रिपेयरसाथी लोड हो रहा है...',
    'error.title': 'रिपेयरसाथी से जुड़ नहीं पा रहे',
    'error.retry': 'फिर कोशिश करें',
    'error.apiFallback': 'सर्वर ने जवाब नहीं दिया।',
    'home.greeting': 'नमस्ते! आज क्या काम है? बस बोलिए, मैं आपकी मदद करूँगा।',
    'home.speakHint': 'माइक दबाएँ और हिंदी, हिंग्लिश, मराठी या अंग्रेज़ी में बोलिए।',
    'home.todaysJobs': 'आज का काम',
    'home.noJobsToday': 'आज कोई काम शेड्यूल नहीं है।',
    'home.pendingPayments': 'बाकी पेमेंट',
    'home.customersOwe': '{count} ग्राहक — {amount} बाकी',
    'home.allPaid': 'सब ठीक — कोई बाकी नहीं।',
    'home.exampleCommands': 'बोलकर देखें',
    'home.example1': 'राहुल के लिए नया AC रिपेयर जॉब जोड़ें।',
    'home.example2': 'आज के सभी काम बताएं।',
    'home.example3': 'राहुल का काम पूरा हो गया है।',
    'home.example4': 'राहुल ने 500 रुपये दिए।',
    'home.example5': 'किन ग्राहकों का भुगतान बाकी है?',
    'home.tapJobHint': 'काम पर टैप करें — स्टेटस, समय या पेमेंट अपडेट करें।',
    'home.viewOutstanding': 'बाकी वाले ग्राहक देखें',
    'work.tabJobs': 'काम',
    'work.tabCustomers': 'ग्राहक',
    'work.filterUpcoming': 'आगे का',
    'work.filterCompleted': 'पूरा',
    'work.filterAll': 'सब',
    'settings.title': 'सेटिंग',
    'settings.subtitle': 'भाषा और दुकान की जानकारी।',
    'settings.uiLanguage': 'ऐप की भाषा',
    'settings.uiLanguageHint': 'स्क्रीन पर मेनू, बटन और लेबल बदलते हैं।',
    'settings.spokenLanguage': 'जब आप बोलें',
    'settings.spokenLanguageHint': 'माइक किस भाषा में सुनेगा।',
    'settings.responseLanguage': 'सहायक का जवाब',
    'settings.responseLanguageHint': 'जवाब किस भाषा में मिलेगा (आवाज़ और लिखित)।',
    'settings.businessName': 'दुकान / व्यवसाय का नाम',
    'settings.ownerName': 'आपका नाम',
    'settings.businessType': 'किस तरह का काम',
    'settings.phone': 'फ़ोन नंबर',
    'settings.tts': 'जवाब ज़ोर से सुनाएँ',
    'settings.save': 'सेव करें',
    'settings.saving': 'सेव हो रहा है...',
    'settings.saved': 'सेव हो गया।',
    'settings.resetDemo': 'डेमो डेटा रीसेट',
    'settings.resetting': 'रीसेट हो रहा है...',
    'settings.resetHint': 'डेमो के लिए नमूना ग्राहक और काम वापस आ जाते हैं।',
    'voice.tapToSpeak': 'बोलने के लिए माइक दबाएँ',
    'voice.listening': 'सुन रहा हूँ…',
    'voice.listeningPauseHint': 'सुन रहा हूँ… बोलना खत्म होते ही भेज दिया जाएगा। बदलना हो तो रोकें, फिर लिखकर भेजें।',
    'voice.processing': 'समझ रहा हूँ...',
    'voice.transcriptLabel': 'आपने क्या कहा (बदल सकते हैं)',
    'voice.understand': 'भेजें',
    'voice.clear': 'हटाएँ',
    'voice.cancel': 'रद्द',
    'voice.confirmSave': 'पक्का करके सेव',
    'voice.reply': 'रिपेयरसाथी',
    'voice.examples': 'उदाहरण (टैप करके आज़माएँ)',
    'voice.noSpeech': 'पहले कुछ बोलें या लिखें।',
    'voice.typeFallback': 'नीचे लिखें या उदाहरण टैप करें',
    'voice.reviewBeforeSave': 'सेव से पहले देख लें',
    'voice.currentValue': 'अभी',
    'voice.proposedValue': 'नया',
    'voice.fieldLabel': 'फ़ील्ड',
    'voice.originalTranscript': 'मूल बातचीत',
    'voice.nlpNormalized': 'हमने ऐसे समझा (ऊपर सुधार सकते हैं)',
    'voice.nlpHint': 'अगर बोली गलत लिखी गई हो तो ऊपर बदलें; नीचे के फ़ील्ड इरादे (NLP) से हैं।',
    'voice.clarificationTitle': 'एक और जानकारी चाहिए',
    'voice.draftTitle': 'जॉब अधूरी है',
    'voice.draftHint': 'नीचे की जानकारी सुरक्षित है — कमी पूरी करें या नाम हाथ से ठीक करें।',
    'voice.draftCancel': 'ड्राफ्ट रद्द करें',
    'voice.draftSaveJob': 'जॉब सेव करें',
    'voice.draftMissingLabel': 'अभी चाहिए',
    'voice.sttErrorTitle': 'बोली की पहचान',
    'voice.nlpErrorTitle': 'कमांड समझने में दिक्कत',
    'voice.speakResponse': 'जवाब सुनें',
    'voice.micStart': 'बोलने के लिए माइक',
    'voice.micStop': 'रिकॉर्डिंग रोकें',
    'voice.confirmJob': 'काम / सर्विस',
    'voice.validationMissing': 'सेव से पहले ग्राहक और सर्विस भरें।',
    'voice.customer': 'ग्राहक',
    'voice.service': 'काम / सर्विस',
    'voice.estimatedCost': 'अनुमान (₹)',
    'voice.appointment': 'अपॉइंटमेंट',
    'voice.appointmentIstHint': 'IST',
    'voice.appointmentPreview': 'सेव होगा',
    'voice.appointmentVoiceHint': 'आपकी आवाज़ से',
    'voice.appointmentEmpty': 'तारीख और समय चुनें, या नीचे टैप करें।',
    'voice.appointmentQuick': 'जल्दी चुनें',
    'voice.pickDate': 'तारीख',
    'voice.pickTime': 'समय',
    'voice.slotTodayMorning': 'आज 10 बजे',
    'voice.slotTodayAfternoon': 'आज 2 बजे',
    'voice.slotTomorrowMorning': 'कल 10 बजे',
    'voice.slotTomorrowAfternoon': 'कल 2 बजे',
    'voice.notScheduled': 'तय नहीं',
    'voice.newStatus': 'स्टेटस',
    'voice.amountReceived': 'रकम (₹)',
    'voice.paymentMethod': 'कैसे मिला',
    'voice.phone': 'फ़ोन',
    'voice.placeholder':
      'उदाहरण: राहुल का AC रिपेयर जॉब जोड़ें। अनुमानित कीमत 1500 रुपये है।',
    'voice.error.micDenied': 'माइक की अनुमति नहीं है। ब्राउज़र में अनुमति दें या नीचे लिखें।',
    'voice.error.noSpeech': 'आवाज़ नहीं सुनाई दी। माइक दबाकर फिर बोलें या नीचे लिखें।',
    'voice.error.langUnsupported': 'यह भाषा यहाँ काम नहीं करती। Hinglish आज़माएँ या लिखें।',
    'voice.error.generic': 'आवाज़ की गड़बड़ ({code})। नीचे लिखकर बदल सकते हैं।',
    'voice.error.startMic': 'माइक शुरू नहीं हुआ। अनुमति देखें या नीचे लिखें।',
    'voice.error.interpret': 'समझ नहीं पाया। फिर कोशिश करें या ऊपर लिखावट बदलें।',
    'voice.error.save': 'सेव नहीं हुआ। फिर कोशिश करें।',
    'voice.browserUnsupported.title': 'इस ब्राउज़र में लाइव माइक नहीं',
    'voice.browserUnsupported.body':
      'फ़ोन या कंप्यूटर पर Chrome/Edge में हिंदी-मराठी माइक चलता है, या नीचे टाइप करें।',
    'voice.cancelledNotice': 'रद्द किया। कुछ सेव नहीं हुआ।',
    'voice.liveRecords': 'आपके रिकॉर्ड से',
    'voice.recentHistory': 'हाल की बातचीत',
    'voice.noPhone': 'फ़ोन नहीं',
    'voice.dueSuffix': 'बाकी',
    'voice.demo.addJob': 'जॉब जोड़ें',
    'voice.demo.complete': 'पूरा मार्क करें',
    'voice.demo.payment': 'पेमेंट दर्ज करें',
    'voice.demo.balance': 'बैलेंस देखें',
    'voice.demo.pending': 'किसका पैसा बाकी है?',
    'voice.conversation.cancel': 'रद्द करें',
    'voice.conversation.you': 'आप',
    'voice.conversation.hint': 'सवाल के बाद, बोलना खत्म होते ही माइक अपने आप खुलेगा। लिखकर Enter भी कर सकते हैं।',
    'voice.conversation.listening': 'सुन रहा है… जवाब बोलना खत्म होते ही भेज दिया जाएगा।',
    'voice.conversation.placeholder': 'जवाब लिखें',
    'voice.conversation.tapRow': 'पंक्ति छुएं या ग्राहक का नाम बोलें',
    'voice.sendAnswer': 'भेजें',
    'voice.chat.speaking': 'रिपेयरसाथी बोल रहा है…',
    'voice.chat.waiting': 'अब आपकी बारी — बोलें या जवाब लिखें',
    'voice.chat.noCatch': 'आवाज़ साफ नहीं सुनाई दी। फिर बोलें, या जवाब लिखें।',
    'voice.chat.notApproval': 'यह साफ हाँ या ना नहीं था। कन्फर्म या रद्द दबाएँ। कुछ सेव नहीं हुआ।',
    'voice.chat.retry': 'फिर सुनें',
    'voice.chat.you': 'आप',
    'voice.chat.assistant': 'रिपेयरसाथी',
    'voice.chat.messageLabel': 'संदेश (बदल सकते हैं)',
    'voice.chat.autoOn': 'खुद सुनना चालू',
    'voice.chat.autoOff': 'खुद सुनना बंद',
    'voice.chat.heard': 'सुना',
    'voice.chat.confirmHint': 'माइक दबाकर “हाँ कन्फर्म” या “रद्द” बोलें, या बटन दबाएँ। पुष्टि से पहले कुछ सेव नहीं होगा।',
    'voice.chat.jobReviewHint':
      'नीचे विवरण देखें। बदलने के लिए बोलें (नाम, सर्विस, फोन, अपॉइंटमेंट, एस्टिमेट) या तैयार हो तो “सेव” बोलें। हाथ से भी बदल सकते हैं।',
    'voice.demo.addJob.cmd':
      'राहुल का एसी रिपेयर जॉब ऐड करो। कल सुबह 11 बजे अपॉइंटमेंट है। एस्टिमेट 1500 रुपये है।',
    'voice.demo.complete.cmd': 'Rahul ka kaam complete ho gaya.',
    'voice.demo.payment.cmd': 'Rahul ne 500 rupaye diye.',
    'voice.demo.balance.cmd': 'Rahul ka kitna payment baaki hai?',
    'voice.demo.pending.cmd': 'Kitne customers ka payment abhi baaki hai?',
    'customers.search': 'ग्राहक खोजें...',
    'customers.add': 'ग्राहक जोड़ें',
    'customers.noMatch': 'कोई ग्राहक नहीं मिला।',
    'customers.viewHistory': 'विवरण',
    'customers.jobs': 'काम',
    'customers.due': 'बाकी',
    'customers.paidLabel': 'मिला',
    'customers.addTitle': 'नया ग्राहक',
    'customers.editTitle': 'ग्राहक बदलें',
    'customers.nameLabel': 'पूरा नाम *',
    'customers.phoneLabel': 'फ़ोन',
    'customers.addressLabel': 'पता',
    'customers.notesLabel': 'नोट',
    'customers.nameRequired': 'नाम ज़रूरी है।',
    'customers.saveError': 'ग्राहक सेव नहीं हुआ।',
    'customers.namePlaceholder': 'जैसे राहुल शर्मा',
    'customers.addressPlaceholder': 'मकान, इलाका',
    'customers.notesPlaceholder': 'मशीन, विज़िट नोट...',
    'customers.noPhone': 'फ़ोन नहीं',
    'customers.addedOn': 'जोड़ा {date}',
    'customers.loadingDetail': 'लोड हो रहा है...',
    'customers.detail.totalBilled': 'कुल बिल',
    'customers.detail.paid': 'मिल चुका',
    'customers.detail.outstanding': 'बाकी',
    'customers.detail.jobsTitle': 'काम ({count})',
    'customers.detail.noJobs': 'अभी कोई काम नहीं।',
    'customers.detail.paymentsTitle': 'पेमेंट ({count})',
    'customers.detail.noPayments': 'अभी कोई पेमेंट नहीं।',
    'customers.detail.balance': 'बाकी: {amount}',
    'customers.detail.notesPrefix': 'नोट:',
    'customers.filterOutstanding': 'सिर्फ बाकी',
    'customers.filterAllBalances': 'सभी ग्राहक',
    'customers.recordPayment': 'पेमेंट दर्ज करें',
    'customers.paymentSuccess': '{amount} दर्ज हुआ। अब बाकी {balance}।',
    'jobSheet.appointment': 'समय / अपॉइंटमेंट',
    'jobSheet.status': 'काम की स्थिति',
    'jobSheet.recordPayment': 'पेमेंट दर्ज करें',
    'jobSheet.amountPlaceholder': 'पूरा या आंशिक रकम',
    'jobSheet.partialHint': 'पूरी बाकी से कम रकम भी डाल सकते हैं।',
    'jobSheet.savePayment': 'पेमेंट सेव करें',
    'jobSheet.saved': 'काम अपडेट हो गया।',
    'jobSheet.paymentRecorded': '{amount} मिला। ग्राहक की बाकी: {balance}।',
    'jobSheet.invalidAmount': 'सही रकम डालें।',
    'jobSheet.paymentError': 'पेमेंट दर्ज नहीं हुआ।',
    'jobs.search': 'काम खोजें...',
    'jobs.newJob': 'काम जोड़ें',
    'jobs.noMatch': 'कोई काम नहीं मिला।',
    'jobs.paid': 'मिला',
    'jobs.due': 'बाकी',
    'jobs.createTitle': 'नया काम',
    'jobs.editTitle': 'काम बदलें',
    'jobs.customerLabel': 'ग्राहक *',
    'jobs.serviceLabel': 'सर्विस *',
    'jobs.appointmentLabel': 'तारीख और समय',
    'jobs.estimatedLabel': 'अनुमान (₹)',
    'jobs.finalLabel': 'अंतिम रकम (₹)',
    'jobs.statusLabel': 'स्टेटस',
    'jobs.descriptionLabel': 'विवरण',
    'jobs.customerRequired': 'ग्राहक और सर्विस ज़रूरी हैं।',
    'jobs.saveError': 'काम सेव नहीं हुआ।',
    'jobs.servicePlaceholder': 'जैसे AC repair, पाइप लीक',
    'jobs.finalPlaceholder': 'अनुमान जैसा',
    'jobs.descriptionPlaceholder': 'पार्ट्स, समस्या...',
    'jobs.updateStatusAria': 'स्टेटस बदलें',
    'jobs.editJob': 'काम बदलें',
    'jobs.deleteJob': 'काम हटाएं',
    'jobs.deleteConfirm':
      '{customer} — {service} का यह काम हटाएं? वापस नहीं होगा। जो पेमेंट दर्ज हैं वे ग्राहक पर रहेंगे।',
    'jobs.deleteError': 'काम हट नहीं सका।',
    'jobSheet.deleteJob': 'यह काम हटाएं',
    'status.New': 'नया',
    'status.Scheduled': 'शेड्यूल',
    'status.In Progress': 'चल रहा',
    'status.Completed': 'पूरा',
    'status.Cancelled': 'रद्द',
    'payment.Paid': 'पूरा भुगतान',
    'payment.Partially Paid': 'आधा भुगतान',
    'payment.Unpaid': 'बाकी',
    'paymentMethod.Cash': 'नकद',
    'paymentMethod.UPI': 'UPI',
    'paymentMethod.Card': 'कार्ड',
    'paymentMethod.Bank Transfer': 'बैंक',
    'common.all': 'सब',
    'common.cancel': 'रद्द',
    'common.save': 'सेव',
    'common.saving': 'सेव हो रहा है...',
    'common.close': 'बंद',
    'common.edit': 'बदलें',
    'common.delete': 'हटाएं',
    'format.notScheduled': 'समय नहीं',
    'format.dateDash': '—',
    'header.pending': 'बाकी',
  },
  enBase
);

const mrBase = buildMessages(
  {
    'app.name': 'रिपेअरसाथी',
    'app.tagline': 'तुमचा व्यवसाय सोपा',
    'nav.home': 'होम',
    'nav.work': 'काम',
    'nav.settings': 'सेटिंग',
    loading: 'रिपेअरसाथी लोड होत आहे...',
    'error.title': 'रिपेअरसाथीशी जोडू शकत नाही',
    'error.retry': 'पुन्हा प्रयत्न',
    'error.apiFallback': 'सर्व्हरने उत्तर दिले नाही.',
    'home.greeting': 'नमस्कार! आज काय काम आहे? फक्त बोला — मी मदत करेन.',
    'home.speakHint': 'माइक दाबा आणि हिंदी, हिंग्लिश, मराठी किंवा इंग्रजीत बोला.',
    'home.todaysJobs': 'आजचे काम',
    'home.noJobsToday': 'आज कोणतेही काम शेड्यूल नाही.',
    'home.pendingPayments': 'बाकी पेमेंट',
    'home.customersOwe': '{count} ग्राहक — {amount} बाकी',
    'home.allPaid': 'सर्व ठीक — काही बाकी नाही.',
    'home.exampleCommands': 'बोलून पाहा',
    'home.example1': 'राहुलसाठी नवीन AC रिपेअरचे काम जोडा.',
    'home.example2': 'आजची सर्व कामे सांगा.',
    'home.example3': 'राहुलचे काम पूर्ण झाले आहे.',
    'home.example4': 'राहुलने 500 रुपये दिले.',
    'home.example5': 'कोणत्या ग्राहकांचे पैसे बाकी आहेत?',
    'home.tapJobHint': 'कामावर टॅप करा — स्थिती, वेळ किंवा पेमेंट बदला.',
    'home.viewOutstanding': 'बाकी असलेले ग्राहक पाहा',
    'work.tabJobs': 'काम',
    'work.tabCustomers': 'ग्राहक',
    'work.filterUpcoming': 'पुढचे',
    'work.filterCompleted': 'पूर्ण',
    'work.filterAll': 'सर्व',
    'settings.title': 'सेटिंग',
    'settings.subtitle': 'भाषा आणि दुकान माहिती.',
    'settings.uiLanguage': 'अॅप भाषा',
    'settings.uiLanguageHint': 'स्क्रीनवरील मेनू, बटणे आणि लेबल बदलतात.',
    'settings.spokenLanguage': 'जेव्हा तुम्ही बोलता',
    'settings.spokenLanguageHint': 'माइक कोणत्या भाषेत ऐकेल.',
    'settings.responseLanguage': 'सहाय्यक उत्तर',
    'settings.responseLanguageHint': 'उत्तर कोणत्या भाषेत (आवाज आणि लिखित).',
    'settings.businessName': 'व्यवसायाचे नाव',
    'settings.ownerName': 'तुमचे नाव',
    'settings.businessType': 'कामाचा प्रकार',
    'settings.phone': 'फोन नंबर',
    'settings.tts': 'उत्तर मोठ्याने ऐकवा',
    'settings.save': 'जतन करा',
    'settings.saving': 'जतन होत आहे...',
    'settings.saved': 'जतन झाले.',
    'settings.resetDemo': 'डेमो डेटा रीसेट',
    'settings.resetting': 'रीसेट होत आहे...',
    'settings.resetHint': 'डेमोसाठी नमुना ग्राहक आणि काम परत येतात.',
    'voice.tapToSpeak': 'बोलण्यासाठी माइक दाबा',
    'voice.listening': 'ऐकत आहे…',
    'voice.listeningPauseHint': 'ऐकत आहे… बोलणे संपताच पाठवले जाईल. बदलण्यासाठी थांबवा, मग लिहून पाठवा.',
    'voice.processing': 'समजून घेत आहे...',
    'voice.transcriptLabel': 'तुम्ही काय म्हणाल (बदलू शकता)',
    'voice.understand': 'पाठवा',
    'voice.clear': 'काढा',
    'voice.cancel': 'रद्द',
    'voice.confirmSave': 'नक्की करून जतन',
    'voice.reply': 'रिपेअरसाथी',
    'voice.examples': 'उदाहरण (टॅप करून पहा)',
    'voice.noSpeech': 'आधी काहीतरी बोला किंवा लिहा.',
    'voice.typeFallback': 'खाली लिहा किंवा उदाहरण टॅप करा',
    'voice.reviewBeforeSave': 'जतन करण्यापूर्वी तपासा',
    'voice.currentValue': 'आता',
    'voice.proposedValue': 'नवे',
    'voice.fieldLabel': 'फील्ड',
    'voice.originalTranscript': 'मूळ बोलणे',
    'voice.nlpNormalized': 'आम्ही असे समजले (वरून दुरुस्त करा)',
    'voice.nlpHint': 'बोलणे चुकीचे लिहिले असेल तर वर बदला; खालील फील्ड हेतू (NLP) वरून आहेत.',
    'voice.clarificationTitle': 'आणखी एक माहिती हवी',
    'voice.draftTitle': 'काम अपूर्ण आहे',
    'voice.draftHint': 'खालील माहिती साठवली आहे — उरलेले सांगा किंवा नाव स्वहस्ते दुरुस्त करा.',
    'voice.draftCancel': 'ड्राफ्ट रद्द करा',
    'voice.draftSaveJob': 'काम सेव्ह करा',
    'voice.draftMissingLabel': 'अजून हवे',
    'voice.sttErrorTitle': 'बोली ओळख',
    'voice.nlpErrorTitle': 'कमांड समजण्यात अडचण',
    'voice.speakResponse': 'उत्तर ऐका',
    'voice.micStart': 'बोलण्यासाठी माइक',
    'voice.micStop': 'रेकॉर्डिंग थांबवा',
    'voice.confirmJob': 'काम / सर्व्हिस',
    'voice.validationMissing': 'जतन करण्यापूर्वी ग्राहक आणि सर्व्हिस भरा.',
    'voice.customer': 'ग्राहक',
    'voice.service': 'काम / सर्व्हिस',
    'voice.estimatedCost': 'अंदाज (₹)',
    'voice.appointment': 'अपॉइंटमेंट',
    'voice.appointmentIstHint': 'IST',
    'voice.appointmentPreview': 'जतन होईल',
    'voice.appointmentVoiceHint': 'तुमच्या बोलण्यातून',
    'voice.appointmentEmpty': 'तारीख आणि वेळ निवडा किंवा खाली टॅप करा.',
    'voice.appointmentQuick': 'लवकर निवड',
    'voice.pickDate': 'तारीख',
    'voice.pickTime': 'वेळ',
    'voice.slotTodayMorning': 'आज 10',
    'voice.slotTomorrowMorning': 'उद्या 10',
    'voice.slotTodayAfternoon': 'आज 2',
    'voice.slotTomorrowAfternoon': 'उद्या 2',
    'voice.notScheduled': 'ठरलेले नाही',
    'voice.newStatus': 'स्थिती',
    'voice.amountReceived': 'रक्कम (₹)',
    'voice.paymentMethod': 'कसे मिळाले',
    'voice.phone': 'फोन',
    'voice.placeholder':
      'उदाहरण: राहुलसाठी AC रिपेअरचे काम जोडा. अंदाजे किंमत 1500 रुपये आहे.',
    'voice.error.micDenied': 'माइक परवानगी नाही. ब्राउझरमध्ये परवानगी द्या किंवा खाली लिहा.',
    'voice.error.noSpeech': 'आवाज ऐकू आला नाही. माइक दाबून पुन्हा बोला किंवा लिहा.',
    'voice.error.langUnsupported': 'ही भाषा येथे चालत नाही. Hinglish वापरा किंवा लिहा.',
    'voice.error.generic': 'आवाज त्रुटी ({code}). खाली लिहू शकता.',
    'voice.error.startMic': 'माइक सुरू झाला नाही. परवानगी तपासा किंवा लिहा.',
    'voice.error.interpret': 'समजले नाही. पुन्हा प्रयत्न करा.',
    'voice.error.save': 'जतन झाले नाही. पुन्हा प्रयत्न.',
    'voice.browserUnsupported.title': 'या ब्राउझरमध्ये लाइव्ह माइक नाही',
    'voice.browserUnsupported.body':
      'फोन/पीसीवर Chrome/Edge मध्ये हिंदी-मराठी माइक चांगला चालतो, किंवा खाली टाइप करा.',
    'voice.cancelledNotice': 'रद्द. काहीही जतन झाले नाही.',
    'voice.liveRecords': 'तुमच्या नोंदींमधून',
    'voice.recentHistory': 'अलीकडील संवाद',
    'voice.noPhone': 'फोन नाही',
    'voice.dueSuffix': 'बाकी',
    'voice.demo.addJob': 'जॉब जोडा',
    'voice.demo.complete': 'पूर्ण मार्क करा',
    'voice.demo.payment': 'पेमेंट नोंदवा',
    'voice.demo.balance': 'शिल्लक पहा',
    'voice.demo.pending': 'कोणाचे पैसे बाकी आहेत?',
    'voice.conversation.cancel': 'रद्द करा',
    'voice.conversation.you': 'तुम्ही',
    'voice.conversation.hint': 'प्रश्नांनंतर, बोलणे संपल्यावर माइक आपोआप सुरू होईल. लिहून Enter ही दाबू शकता.',
    'voice.conversation.listening': 'ऐकत आहे… उत्तर संपताच पाठवले जाईल.',
    'voice.conversation.placeholder': 'उत्तर लिहा',
    'voice.conversation.tapRow': 'ओळ टॅप करा किंवा ग्राहकाचे नाव सांगा',
    'voice.sendAnswer': 'पाठवा',
    'voice.chat.speaking': 'रिपेअरसाथी बोलत आहे…',
    'voice.chat.waiting': 'आता तुमची पाळी — बोला किंवा उत्तर लिहा',
    'voice.chat.noCatch': 'आवाज स्पष्ट ऐकू आला नाही. पुन्हा बोला, किंवा उत्तर लिहा.',
    'voice.chat.notApproval': 'हे स्पष्ट होय किंवा नाही नव्हते. कन्फर्म किंवा रद्द दाबा. काहीही जतन झाले नाही.',
    'voice.chat.retry': 'पुन्हा ऐका',
    'voice.chat.you': 'तुम्ही',
    'voice.chat.assistant': 'रिपेअरसाथी',
    'voice.chat.messageLabel': 'संदेश (बदलू शकता)',
    'voice.chat.autoOn': 'आपोआप ऐकणे सुरू',
    'voice.chat.autoOff': 'आपोआप ऐकणे बंद',
    'voice.chat.heard': 'ऐकले',
    'voice.chat.confirmHint': 'माइक दाबून “होय कन्फर्म” किंवा “रद्द” म्हणा, किंवा बटण वापरा. पुष्टीशिवाय काहीही जतन होणार नाही.',
    'voice.chat.jobReviewHint':
      'खाली तपशील पहा. बदलण्यासाठी बोला (नाव, सेवा, फोन, भेट, अंदाज) किंवा “सेव्ह” म्हणा. स्वहस्तानेही बदलता येईल.',
    'voice.demo.addJob.cmd':
      'राहुलसाठी AC रिपेअरचे काम जोडा. उद्या सकाळी 11 वाजता. अंदाज 1500 रुपये.',
    'voice.demo.complete.cmd': 'राहुलचं काम पूर्ण झालं.',
    'voice.demo.payment.cmd': 'Rahul ne 500 rupaye diye.',
    'voice.demo.balance.cmd': 'Rahul ka kitna payment baaki hai?',
    'voice.demo.pending.cmd': 'Kitne customers ka payment abhi baaki hai?',
    'customers.search': 'ग्राहक शोधा...',
    'customers.add': 'ग्राहक जोडा',
    'customers.noMatch': 'ग्राहक सापडले नाहीत.',
    'customers.viewHistory': 'तपशील',
    'customers.jobs': 'कामे',
    'customers.due': 'बाकी',
    'customers.paidLabel': 'मिळाले',
    'customers.addTitle': 'नवीन ग्राहक',
    'customers.editTitle': 'ग्राहक बदला',
    'customers.nameLabel': 'पूर्ण नाव *',
    'customers.phoneLabel': 'फोन',
    'customers.addressLabel': 'पत्ता',
    'customers.notesLabel': 'नोंद',
    'customers.nameRequired': 'नाव आवश्यक आहे.',
    'customers.saveError': 'ग्राहक जतन झाला नाही.',
    'customers.namePlaceholder': 'उदा. राहुल शर्मा',
    'customers.addressPlaceholder': 'घर, भाग',
    'customers.notesPlaceholder': 'मशीन, भेट नोंद...',
    'customers.noPhone': 'फोन नाही',
    'customers.addedOn': 'जोडले {date}',
    'customers.loadingDetail': 'लोड होत आहे...',
    'customers.detail.totalBilled': 'एकूण बिल',
    'customers.detail.paid': 'मिळाले',
    'customers.detail.outstanding': 'बाकी',
    'customers.detail.jobsTitle': 'कामे ({count})',
    'customers.detail.noJobs': 'अजून काम नाही.',
    'customers.detail.paymentsTitle': 'पेमेंट ({count})',
    'customers.detail.noPayments': 'अजून पेमेंट नाही.',
    'customers.detail.balance': 'बाकी: {amount}',
    'customers.detail.notesPrefix': 'नोंद:',
    'customers.filterOutstanding': 'फक्त बाकी',
    'customers.filterAllBalances': 'सर्व ग्राहक',
    'customers.recordPayment': 'पेमेंट नोंदवा',
    'customers.paymentSuccess': '{amount} नोंद झाली. आता बाकी {balance}.',
    'jobSheet.appointment': 'वेळ / अपॉइंटमेंट',
    'jobSheet.status': 'कामाची स्थिती',
    'jobSheet.recordPayment': 'पेमेंट नोंदवा',
    'jobSheet.amountPlaceholder': 'पूर्ण किंवा अर्धी रक्कम',
    'jobSheet.partialHint': 'एकूण बाकीपेक्षा कमी रक्कमही टाकू शकता.',
    'jobSheet.savePayment': 'पेमेंट जतन',
    'jobSheet.saved': 'काम अपडेट झाले.',
    'jobSheet.paymentRecorded': '{amount} मिळाले. ग्राहक बाकी: {balance}.',
    'jobSheet.invalidAmount': 'योग्य रक्कम टाका.',
    'jobSheet.paymentError': 'पेमेंट नोंद झाला नाही.',
    'jobs.search': 'काम शोधा...',
    'jobs.newJob': 'काम जोडा',
    'jobs.noMatch': 'काम सापडले नाही.',
    'jobs.paid': 'मिळाले',
    'jobs.due': 'बाकी',
    'jobs.createTitle': 'नवीन काम',
    'jobs.editTitle': 'काम बदला',
    'jobs.customerLabel': 'ग्राहक *',
    'jobs.serviceLabel': 'सर्व्हिस *',
    'jobs.appointmentLabel': 'तारीख आणि वेळ',
    'jobs.estimatedLabel': 'अंदाज (₹)',
    'jobs.finalLabel': 'अंतिम रक्कम (₹)',
    'jobs.statusLabel': 'स्थिती',
    'jobs.descriptionLabel': 'तपशील',
    'jobs.customerRequired': 'ग्राहक आणि सर्व्हिस आवश्यक.',
    'jobs.saveError': 'काम जतन झाले नाही.',
    'jobs.servicePlaceholder': 'उदा. AC repair, पाइप',
    'jobs.finalPlaceholder': 'अंदाजाइतकेच',
    'jobs.descriptionPlaceholder': 'पार्ट्स, समस्या...',
    'jobs.updateStatusAria': 'स्थिती बदला',
    'jobs.editJob': 'काम बदला',
    'jobs.deleteJob': 'काम काढा',
    'jobs.deleteConfirm':
      '{customer} — {service} हा काम काढायचा? परत मिळणार नाही. नोंद केलेले पेमेंट ग्राहकावरच राहतील.',
    'jobs.deleteError': 'काम काढता आले नाही.',
    'jobSheet.deleteJob': 'हा काम काढा',
    'status.New': 'नवीन',
    'status.Scheduled': 'शेड्यूल',
    'status.In Progress': 'चालू',
    'status.Completed': 'पूर्ण',
    'status.Cancelled': 'रद्द',
    'payment.Paid': 'पूर्ण भरले',
    'payment.Partially Paid': 'अर्धे भरले',
    'payment.Unpaid': 'बाकी',
    'paymentMethod.Cash': 'रोख',
    'paymentMethod.UPI': 'UPI',
    'paymentMethod.Card': 'कार्ड',
    'paymentMethod.Bank Transfer': 'बँक',
    'common.all': 'सर्व',
    'common.cancel': 'रद्द',
    'common.save': 'जतन',
    'common.saving': 'जतन होत आहे...',
    'common.close': 'बंद',
    'common.edit': 'बदला',
    'common.delete': 'काढा',
    'format.notScheduled': 'वेळ नाही',
    'format.dateDash': '—',
    'header.pending': 'बाकी',
  },
  enBase
);

export const MESSAGES: Record<UiLanguage, Record<MessageKey, string>> = {
  en: enBase,
  hi: hiBase,
  mr: mrBase,
};

export const UI_LANG_STORAGE_KEY = 'repairsaathi_ui_language';

export function tMessage(lang: UiLanguage, key: MessageKey, vars?: Record<string, string>): string {
  let text = MESSAGES[lang][key] ?? MESSAGES.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, v);
    }
  }
  return text;
}

export const JOB_STATUSES = ['New', 'Scheduled', 'In Progress', 'Completed', 'Cancelled'] as const;
export const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer'] as const;