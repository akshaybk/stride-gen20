import UIKit
import WebKit
import CoreLocation
import UserNotifications

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application:UIApplication,didFinishLaunchingWithOptions options:[UIApplication.LaunchOptionsKey:Any]?=nil)->Bool{
        let w=UIWindow(frame:UIScreen.main.bounds)
        w.rootViewController=Dashboard()
        window=w;w.makeKeyAndVisible()
        return true
    }
}

final class Dashboard: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply, CLLocationManagerDelegate {
    private let radio=Band()
    private var store:Store!
    private var web:WKWebView!
    private let location=CLLocationManager()
    private var tracking=false
    private var background=UIBackgroundTaskIdentifier.invalid
    private var smoke:Bool {
        #if targetEnvironment(simulator)
        return ProcessInfo.processInfo.arguments.contains("--smoke-test")
        #else
        return false
        #endif
    }
    private var root:URL { Bundle.main.bundleURL.appendingPathComponent("ui") }

    override func viewDidLoad(){
        super.viewDidLoad()
        UNUserNotificationCenter.current().delegate=self
        view.backgroundColor=UIColor.systemBackground
        do {store=try Store()} catch {fatalScreen(error.localizedDescription);return}
        let config=WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"stride")
        web=WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate=self;web.uiDelegate=self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.isOpaque=false;web.backgroundColor=view.backgroundColor
        web.translatesAutoresizingMaskIntoConstraints=false;view.addSubview(web)
        NSLayoutConstraint.activate([web.topAnchor.constraint(equalTo:view.topAnchor),web.bottomAnchor.constraint(equalTo:view.bottomAnchor),web.leadingAnchor.constraint(equalTo:view.leadingAnchor),web.trailingAnchor.constraint(equalTo:view.trailingAnchor)])
        radio.event = {[weak self] name,value in self?.emit(name,value)}
        location.delegate=self
        NotificationCenter.default.addObserver(self,selector:#selector(foreground),name:UIApplication.didBecomeActiveNotification,object:nil)
        NotificationCenter.default.addObserver(self,selector:#selector(suspend),name:UIApplication.didEnterBackgroundNotification,object:nil)
        loadUI()
    }
    @objc private func foreground(){
        endTask()
        if syncExpired {
            syncExpired=false
            radio.stop("Sync interrupted. Reconnecting…")
        }
        emit("active",true)
    }
    @objc private func suspend(){
        guard background == .invalid else{return}
        background=UIApplication.shared.beginBackgroundTask(withName:"Finish Stride sync"){ [weak self] in self?.expireSync() }
        emit("background",true)
    }
    private var syncExpired=false
    private func expireSync(){
        syncExpired=true
        endTask()
    }
    private func endTask(){
        if background != .invalid {UIApplication.shared.endBackgroundTask(background);background = .invalid}
    }
    private func fatalScreen(_ message:String){
        let label=UILabel(frame:view.bounds.insetBy(dx:20,dy:80));label.numberOfLines=0
        label.text="Stride could not open its local data. "+message;view.addSubview(label)
        if smoke {smokeReport("FAIL "+message)}
    }
    private func loadUI(){
        do{
            let snapshot=try store.read()
            let boot=try JSONSerialization.data(withJSONObject:["data":snapshot,"known":radio.known,"smoke":smoke])
            let controller=web.configuration.userContentController
            controller.removeAllUserScripts()
            controller.addUserScript(WKUserScript(source:"window.strideInitial=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob('"+boot.base64EncodedString()+"'),c=>c.charCodeAt(0))));",injectionTime:.atDocumentStart,forMainFrameOnly:true))
            web.loadFileURL(root.appendingPathComponent("index.html"),allowingReadAccessTo:root)
        }catch{fatalScreen(error.localizedDescription)}
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView){
        radio.stop("Reconnecting");stopGPS();loadUI()
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void){
        if let url=action.request.url {
            if url.isFileURL && url.standardizedFileURL.path==root.appendingPathComponent("index.html").standardizedFileURL.path {
                decisionHandler(.allow);return
            }
            if action.navigationType == .linkActivated && url.scheme=="https" && url.host=="github.com" {UIApplication.shared.open(url)}
        }
        decisionHandler(.cancel)
    }
    func emit(_ name:String,_ value:Any){
        web?.callAsyncJavaScript("window.nativeEvent?.(name, value)",arguments:["name":name,"value":value],in:nil,in:.page,completionHandler:nil)
    }
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping (Any?,String?)->Void){
        guard message.frameInfo.isMainFrame,web.url?.isFileURL==true,let obj=message.body as? [String:Any],let op=obj["op"] as? String else{replyHandler(nil,"Invalid request");return}
        switch op {
        case "connect":radio.connect(replyHandler);return
        case "disconnect":radio.stop("Disconnected")
        case "forget":radio.forget()
        case "write":
            guard let str=obj["bytes"] as? String,let bytes=Data(base64Encoded:str) else{replyHandler(nil,"Invalid data");return}
            radio.write(bytes,reply:replyHandler);return
        case "put":
            guard let k=obj["key"] as? String else{replyHandler(nil,"Missing key");return}
            do{try store.put(k,obj["value"] as? String)}catch{replyHandler(nil,"Storage write failed");return}
        case "gps":
            if obj["enabled"] as? Bool == true {
                tracking=true
                if location.authorizationStatus == .notDetermined{location.requestWhenInUseAuthorization()}
                else{locationManagerDidChangeAuthorization(location)}
            }else{stopGPS()}
        case "share":
            guard let name=obj["name"] as? String,name.hasPrefix("stride-"),!name.contains("/"),["csv","json","gpx"].contains((name as NSString).pathExtension),let text=obj["text"] as? String else{replyHandler(nil,"Invalid export");return}
            do{
                let url=FileManager.default.temporaryDirectory.appendingPathComponent(name)
                try Data(text.utf8).write(to:url,options:[.atomic,.completeFileProtection])
                let sheet=UIActivityViewController(activityItems:[url],applicationActivities:nil)
                sheet.completionWithItemsHandler={_,_,_,_ in try? FileManager.default.removeItem(at:url)}
                present(sheet,animated:true)
            }catch{replyHandler(nil,"Export failed");return}
        case "appearance":
            let mode=obj["value"] as? String
            overrideUserInterfaceStyle = mode=="dark" ? .dark : (mode=="light" ? .light : .unspecified)
            setNeedsStatusBarAppearanceUpdate()
        case "notice":
            handleNotice(obj,replyHandler)
            return
        case "permission":
            UNUserNotificationCenter.current().getNotificationSettings { settings in
                DispatchQueue.main.async { replyHandler(settings.authorizationStatus.rawValue,nil) }
            }
            return
        case "openSettings":
            if let url=URL(string:UIApplication.openSettingsURLString){UIApplication.shared.open(url)}
        case "endTask":endTask()
        case "smoke":
            if smoke {
                do{
                    let ok=try store.read()["stride-smoke"]=="persisted"
                    try store.put("stride-smoke",nil)
                    smokeReport(ok ? (obj["result"] as? String ?? "FAIL") : "FAIL SQLite")
                }catch{smokeReport("FAIL storage")}
            }
        default:replyHandler(nil,"Unknown action");return
        }
        replyHandler(true,nil)
    }
    private func smokeReport(_ report:String){
        let file=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0].appendingPathComponent("smoke.txt")
        try? report.write(to:file,atomically:true,encoding:.utf8)
    }
    private func stopGPS(){tracking=false;location.stopUpdatingLocation();UIApplication.shared.isIdleTimerDisabled=false}
    func locationManagerDidChangeAuthorization(_ manager:CLLocationManager){
        guard tracking else{return}
        switch manager.authorizationStatus {
        case .authorizedAlways,.authorizedWhenInUse:
            manager.desiredAccuracy=kCLLocationAccuracyBest
            manager.activityType = .fitness
            manager.distanceFilter=4
            manager.allowsBackgroundLocationUpdates=true
            manager.showsBackgroundLocationIndicator=true
            manager.startUpdatingLocation()
            UIApplication.shared.isIdleTimerDisabled=true
        case .denied,.restricted:stopGPS();emit("gpsError",true)
        default:break
        }
    }
    func locationManager(_ manager:CLLocationManager,didUpdateLocations locations:[CLLocation]){
        for fix in locations where tracking && fix.horizontalAccuracy>=0 {
            emit("location",["timestamp":fix.timestamp.timeIntervalSince1970*1000,"coords":["accuracy":fix.horizontalAccuracy,"latitude":fix.coordinate.latitude,"longitude":fix.coordinate.longitude]] as [String:Any])
        }
    }
    func locationManager(_ manager:CLLocationManager,didFailWithError error:Error){emit("gpsError",true)}
    func webView(_ webView:WKWebView,runJavaScriptAlertPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping ()->Void){
        let alert=UIAlertController(title:"Stride",message:message,preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:"OK",style:.default){_ in completionHandler()});present(alert,animated:true)
    }
    func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping (Bool)->Void){
        let alert=UIAlertController(title:"Stride",message:message,preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:"Cancel",style:.cancel){_ in completionHandler(false)})
        alert.addAction(UIAlertAction(title:"Continue",style:.default){_ in completionHandler(true)});present(alert,animated:true)
    }
    func webView(_ webView:WKWebView,runJavaScriptTextInputPanelWithPrompt prompt:String,defaultText:String?,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping (String?)->Void){
        let alert=UIAlertController(title:"Stride",message:prompt,preferredStyle:.alert)
        alert.addTextField{$0.text=defaultText}
        alert.addAction(UIAlertAction(title:"Cancel",style:.cancel){_ in completionHandler(nil)})
        alert.addAction(UIAlertAction(title:"Save",style:.default){[weak alert] _ in completionHandler(alert?.textFields?.first?.text)});present(alert,animated:true)
    }
}

extension Dashboard: UNUserNotificationCenterDelegate {
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions)->Void){
        completionHandler([.banner,.list,.sound])
    }
    func handleNotice(_ obj:[String:Any],_ reply:@escaping Reply){
        let text=[
            "sync":"Ready to sync your GEN 20?",
            "bed":"Time to wind down. Wear your GEN 20 for tonight’s sleep.",
            "move":"Take a moment for a movement break.",
            "goal":"You reached your daily step goal.",
            "low":"Your GEN 20 battery is at 20% or less.",
            "test":"Your Stride notifications are working."
        ]
        guard let key=obj["key"] as? String,let body=text[key] else{reply(nil,"Invalid reminder");return}
        let id="stride."+key, center=UNUserNotificationCenter.current()
        guard obj["enabled"] as? Bool == true else{
            center.removePendingNotificationRequests(withIdentifiers:[id])
            reply(true,nil);return
        }
        let daily=["sync","bed","move"].contains(key)
        let minutes=obj["minutes"] as? Int ?? -1
        guard !daily || (0..<1440).contains(minutes) else{reply(nil,"Choose a reminder time.");return}
        center.requestAuthorization(options:[.alert,.sound]){allowed,_ in
            guard allowed else{DispatchQueue.main.async{reply(nil,"Allow notifications in iPhone Settings.")};return}
            if obj["checkOnly"] as? Bool == true {DispatchQueue.main.async{reply(true,nil)};return}
            let content=UNMutableNotificationContent()
            content.title="Stride";content.body=body;content.sound = .default
            var trigger:UNNotificationTrigger?
            if daily {
                trigger=UNCalendarNotificationTrigger(dateMatching:DateComponents(hour:minutes/60,minute:minutes%60),repeats:true)
            }
            center.add(UNNotificationRequest(identifier:id,content:content,trigger:trigger)){error in
                DispatchQueue.main.async{reply(error == nil,error?.localizedDescription)}
            }
        }
    }
}
