/**
 * Hindi for the main labels: titles, buttons, tabs, loading and error messages.
 * Key = the English text exactly as it stands in the page. Text without an entry stays in English, so a
 * missing translation is never blank. Long explanations are kept in English on purpose (see EnglishNote).
 */
export const HINDI: Record<string, string> = {
  // General
  "Loading...": "लोड हो रहा है...", "Loading…": "लोड हो रहा है…", "Loading map...": "मानचित्र लोड हो रहा है...",
  "Try again": "फिर से प्रयास करें", "Close": "बंद करें", "Not available": "उपलब्ध नहीं", "Clear": "साफ़ करें",
  "Back to map": "मानचित्र पर वापस", "Layers": "परतें", "Legend": "संकेत सूची", "Reserves": "रिजर्व", "Summary": "सारांश",
  "Source": "स्रोत", "State": "राज्य", "Area": "क्षेत्रफल", "Boundary": "सीमा", "Elevation": "ऊँचाई",
  "Cannot reach the server": "सर्वर से संपर्क नहीं हो पा रहा है", "Request timed out": "समय समाप्त हो गया",
  "Database unavailable": "डेटाबेस उपलब्ध नहीं है", "Something went wrong": "कुछ गड़बड़ हो गई",
  "Official (OpenStreetMap)": "OpenStreetMap सीमा", "OpenStreetMap outline": "OpenStreetMap सीमा",
  "Approximate study area": "अनुमानित अध्ययन क्षेत्र",
  "National park": "राष्ट्रीय उद्यान", "Tiger reserve": "बाघ अभयारण्य", "Study area (approximate)": "अध्ययन क्षेत्र (अनुमानित)",

  // Fire risk map
  "Fire risk": "अग्नि जोखिम", "Satellite": "उपग्रह", "Strength": "तीव्रता", "Click for details": "विवरण के लिए क्लिक करें",
  "Check this exact spot": "ठीक इसी स्थान की जाँच करें", "Point Analysis": "बिंदु विश्लेषण", "Fire risk score": "अग्नि जोखिम स्कोर",
  "Water Body Detected": "यहाँ जल क्षेत्र है", "Fire predictions are disabled for coordinates located over water.": "जल क्षेत्र के लिए अग्नि अनुमान नहीं दिया जाता।",
  "Temperature": "तापमान", "Humidity": "आर्द्रता", "Wind": "हवा", "Wind speed": "हवा की गति",
  "Could not load the fire risk map. Check that the server is running.": "अग्नि जोखिम मानचित्र लोड नहीं हो सका। कृपया थोड़ी देर बाद प्रयास करें।",
  "The fire risk map is being built from the weather data. This takes a few minutes.": "मौसम के डेटा से अग्नि जोखिम मानचित्र बन रहा है। इसमें कुछ मिनट लगते हैं।",
  "The fire risk map is not available: no weather data right now.": "अग्नि जोखिम मानचित्र उपलब्ध नहीं है: अभी मौसम का डेटा नहीं मिल रहा है।",

  // Reserve Risk Analysis
  "NO CLEAR CHANGE": "कोई स्पष्ट बदलाव नहीं", "CRITICAL": "बहुत बड़ा बदलाव", "SIGNIFICANT": "बड़ा बदलाव", "MODERATE": "स्पष्ट बदलाव", "MINOR": "छोटा बदलाव",
  "The Copernicus satellite service cannot be reached right now. Please try again in a few minutes.": "कोपरनिकस उपग्रह सेवा से अभी संपर्क नहीं हो पा रहा है। कृपया कुछ मिनट बाद फिर कोशिश करें।",
  "The report could not be made. Please try again.": "रिपोर्ट नहीं बन सकी। कृपया फिर कोशिश करें।", "The report took too long. Please try again.": "रिपोर्ट में बहुत समय लगा। कृपया फिर कोशिश करें।",
  "The report cannot be made right now: the database cannot be reached.": "रिपोर्ट अभी नहीं बन सकती: डेटाबेस से संपर्क नहीं हो पा रहा है।",
  "Outside the mapped area": "मानचित्र क्षेत्र से बाहर", "The model covers mainland India only. Pick a point inside the outline.": "मॉडल केवल मुख्य भूमि भारत के लिए है। सीमा के अंदर कोई बिंदु चुनें।", "Highest": "सर्वाधिक",
  "Forest degradation": "वन क्षरण", "Forest cleared": "वन कटाई", "Forest to farmland": "वन से कृषि भूमि", "New built-up area": "नया निर्मित क्षेत्र", "Burn scar": "जला हुआ क्षेत्र", "Vegetation regrowth": "वनस्पति की वापसी",
  "Water-level change": "जल स्तर में परिवर्तन", "Forest": "वन", "Agriculture": "कृषि", "Settlement/construction": "बस्ती/निर्माण", "Built-up": "निर्मित", "Bare soil": "खाली मिट्टी",
  "Water": "जल", "Other vegetation": "अन्य वनस्पति", "Inside ha": "अंदर (हे.)", "Ring ha": "घेरा (हे.)", "Loss in 1 km ring": "1 किमी घेरे में हानि", "Other loss inside": "अंदर अन्य हानि",
  "24 h": "24 घंटे", "2 days": "2 दिन", "3 days": "3 दिन", "5 days": "5 दिन", "Within 5 km outside": "बाहर 5 किमी के भीतर", "Past fires in": "पिछली आग, वर्ष",
  "All years": "सभी वर्ष", "Could not load past fires": "पिछली आग लोड नहीं हो सकी", "Too few fires inside to show a season": "आग का मौसम बताने के लिए अंदर बहुत कम आग दर्ज हुई", "in the last 24 h": "पिछले 24 घंटों में",
  "This page does not exist": "यह पेज मौजूद नहीं है", "Check the address, or use the menu above.": "पता जाँचें या ऊपर का मेनू इस्तेमाल करें।", "Go to the Fire Risk Map": "अग्नि जोखिम मानचित्र पर जाएँ", "Back to top": "ऊपर जाएँ",
  "Reserve Risk Analysis": "रिजर्व जोखिम विश्लेषण", "Model fire risk, weather and map layers per reserve": "हर रिजर्व का मॉडल अग्नि जोखिम, मौसम और मानचित्र परतें",
  "Monitored areas": "निगरानी क्षेत्र", "Map layers": "मानचित्र परतें", "Alerts": "अलर्ट", "Analysis": "विश्लेषण",
  "All on": "सभी चालू", "All off": "सभी बंद", "Reserve outlines": "रिजर्व की सीमाएँ", "Tiger reserve area": "बाघ अभयारण्य क्षेत्र",
  "Rivers & lakes": "नदियाँ और झीलें", "Roads": "सड़कें", "Villages & places": "गाँव और स्थान", "Fires inside reserves (24 h)": "रिजर्व के अंदर आग (24 घंटे)",
  "Map key": "मानचित्र संकेत", "Fires, last 24 h": "आग, पिछले 24 घंटे", "Areas with fires": "आग वाले क्षेत्र",
  "Status of each area": "हर क्षेत्र की स्थिति", "Fires seen by satellite": "उपग्रह द्वारा देखी गई आग", "How it works": "यह कैसे काम करता है",
  "No fires seen": "कोई आग नहीं दिखी", "Fire data is not available": "आग का डेटा उपलब्ध नहीं है", "Loading alerts...": "अलर्ट लोड हो रहे हैं...",
  "Clear now": "अभी साफ़", "Watch": "सतर्क", "Active": "सक्रिय", "Unknown": "अज्ञात",
  "Weather used": "उपयोग किया गया मौसम", "Weather conditions explained": "मौसम की स्थिति का अर्थ", "In words": "शब्दों में", "Model": "मॉडल", "Updated": "अपडेट",
  "Overview": "अवलोकन", "Peak fire months": "सबसे अधिक आग वाले महीने", "Scored point": "जाँचा गया बिंदु",
  "Could not load the analysis": "विश्लेषण लोड नहीं हो सका", "High": "उच्च", "Nominal": "सामान्य", "Low": "कम", "Moderate": "मध्यम",
  "Click any point on the map to score that spot.": "किसी भी स्थान का स्कोर देखने के लिए मानचित्र पर क्लिक करें।",

  // Reserve Fire Alerts
  "Reserve Fire Alerts": "रिजर्व अग्नि अलर्ट", "Base map": "आधार मानचित्र", "Map": "मानचित्र", "Terrain": "भू-आकृति",
  "Monitoring": "निगरानी", "Geo-fence boundaries": "जियो-फेंस सीमाएँ", "5 km watch ring": "5 किमी निगरानी घेरा", "Live fires (NASA FIRMS)": "लाइव आग (NASA FIRMS)",
  "Past fires 2018–2025": "पिछली आग 2018–2025", "Villages": "गाँव", "Police & public offices": "पुलिस और सरकारी कार्यालय", "Named places": "नामित स्थान",
  "Live fires": "लाइव आग", "History": "इतिहास", "Area details": "क्षेत्र विवरण", "Inside the fence": "सीमा के अंदर", "High confidence": "उच्च विश्वसनीयता",
  "Strongest fire": "सबसे तेज़ आग", "Live fire data is not available": "लाइव आग का डेटा उपलब्ध नहीं है", "Areas & layers": "क्षेत्र और परतें", "Fires & details": "आग और विवरण",
  "Cannot load the geo-fences": "जियो-फेंस लोड नहीं हो सके", "Fires per year": "प्रति वर्ष आग", "Geo-fences": "जियो-फेंस", "Show all years": "सभी वर्ष दिखाएँ",
  "Loading past fires…": "पिछली आग लोड हो रही है…", "Open in Google Maps": "Google Maps में खोलें", "Copy": "कॉपी करें", "Copied": "कॉपी हो गया",
  "Asking NASA FIRMS for the latest satellite passes…": "NASA FIRMS से नवीनतम उपग्रह डेटा लिया जा रहा है…",

  // NDVI Change
  "NDVI Change": "एनडीवीआई परिवर्तन", "Run Detection": "तुलना चलाएँ", "Measuring...": "माप हो रहा है...", "Target Zone": "क्षेत्र चुनें", "Time Range": "समय अवधि",
  "Same months, two years": "वही महीने, दो वर्ष", "Any dates": "कोई भी तिथि", "Baseline year": "आधार वर्ष", "Compare year": "तुलना वर्ष", "From month": "किस महीने से", "To month": "किस महीने तक",
  "Baseline period": "आधार अवधि", "Comparison period": "तुलना अवधि", "Baseline": "आधार", "Comparison": "तुलना", "Change Detection": "परिवर्तन पहचान", "Scan History": "पिछली तुलनाएँ",
  "Where the data comes from": "डेटा कहाँ से आता है", "Measuring satellite images...": "उपग्रह चित्र मापे जा रहे हैं...", "The comparison could not be made": "तुलना नहीं हो सकी",
  "Choose a zone and two periods, then press Run Detection": "एक क्षेत्र और दो अवधियाँ चुनें, फिर 'तुलना चलाएँ' दबाएँ", "No scans yet": "अभी तक कोई तुलना नहीं",
  "The scan history could not be loaded.": "पिछली तुलनाएँ लोड नहीं हो सकीं।", "Greenness change": "हरियाली में परिवर्तन", "Relative change": "सापेक्ष परिवर्तन",
  "Green share change": "हरे भाग में परिवर्तन", "Green area lost": "घटा हुआ हरा क्षेत्र", "None": "कोई नहीं", "Median NDVI": "माध्यिका NDVI", "Average NDVI": "औसत NDVI",
  "Green share": "हरा भाग", "Images used": "उपयोग किए गए चित्र", "Zone covered": "मापा गया क्षेत्र", "Pixels measured": "मापे गए पिक्सेल", "Picture not available": "चित्र उपलब्ध नहीं",
  "Loading satellite picture...": "उपग्रह चित्र लोड हो रहा है...", "Download evidence (JSON)": "प्रमाण डाउनलोड करें (JSON)", "How to read these numbers": "इन संख्याओं को कैसे पढ़ें",
  "less green": "हरियाली घटी", "greener": "हरियाली बढ़ी", "about the same": "लगभग समान",

  // NDVI Trend
  "Declining": "गिरावट", "Stable": "स्थिर", "Improving": "सुधार", "Too few years": "वर्ष अपर्याप्त", "Drawn area": "बनाया गया क्षेत्र",
  "Could not load the monitored areas.": "निगरानी क्षेत्र लोड नहीं हो सके।", "Change": "परिवर्तन", "Green cover": "हरा आवरण", "Yearly values": "वार्षिक मान", "Year": "वर्ष",
  "Clear pixels": "साफ़ पिक्सेल", "Check in Copernicus Browser": "Copernicus Browser में जाँचें", "PDF for this area": "इस क्षेत्र की PDF", "How this is measured": "यह कैसे मापा जाता है",
  "Measuring Sentinel-2 images…": "Sentinel-2 चित्र मापे जा रहे हैं…",
  "Drag on the map to draw a rectangle (1–10,000 km²).": "आयत बनाने के लिए मानचित्र पर खींचें (1–10,000 किमी²)।", "Press Esc to cancel.": "रद्द करने के लिए Esc दबाएँ।",

  // Land Cover Change
  "Land Cover Change": "भूमि आवरण परिवर्तन", "Results": "परिणाम", "Patches": "टुकड़े", "Method": "विधि", "Forest loss inside": "अंदर वन हानि", "Loss patches inside": "अंदर हानि के टुकड़े",
  "Forest cover": "वन आवरण", "Change types": "परिवर्तन के प्रकार", "Land cover inside the boundary": "सीमा के अंदर भूमि आवरण", "Data quality": "डेटा की गुणवत्ता", "CSV table": "CSV तालिका",
  "Satellite photo only": "केवल उपग्रह चित्र", "Index change": "सूचकांक परिवर्तन", "Index of one year": "एक वर्ष का सूचकांक", "Change classes": "परिवर्तन वर्ग", "Land cover": "भूमि आवरण",
  "Show change patches (outlines)": "परिवर्तन के टुकड़े दिखाएँ (सीमाएँ)", "Loading the results…": "परिणाम लोड हो रहे हैं…", "Could not load the reserves.": "रिजर्व लोड नहीं हो सके।", "Could not load": "लोड नहीं हो सका",
  "Opacity": "अपारदर्शिता", "Type": "प्रकार",

  // Model Metrics and Research
  "Model Metrics": "मॉडल मेट्रिक्स", "Paper results": "शोध पत्र के परिणाम", "Live map model": "लाइव मानचित्र मॉडल", "Extra checks": "अतिरिक्त जाँच", "What drives the model": "मॉडल किससे प्रभावित होता है",
  "Could not load model information": "मॉडल की जानकारी लोड नहीं हो सकी", "Contents": "विषय सूची", "The paper summary could not be loaded.": "शोध पत्र का सारांश लोड नहीं हो सका।",

  // Login and admin
  "Admin Login": "एडमिन लॉगिन", "Email": "ईमेल", "Password": "पासवर्ड", "Sign In": "साइन इन", "Signing in...": "साइन इन हो रहा है...", "Admin Dashboard": "एडमिन डैशबोर्ड",
  "Logout": "लॉग आउट", "Zones": "क्षेत्र", "Users": "उपयोगकर्ता", "System": "सिस्टम", "Name": "नाम", "Role": "भूमिका", "Status": "स्थिति",
};
