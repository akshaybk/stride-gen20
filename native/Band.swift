import CoreBluetooth
import Foundation

typealias Reply = (Any?, String?) -> Void

final class Band: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
    private let service = CBUUID(string:"18AC"), rx = CBUUID(string:"2AAC"), tx = CBUUID(string:"2AAD")
    private let battery = CBUUID(string:"180F"), level = CBUUID(string:"2A19")
    private var central: CBCentralManager?
    private var device: CBPeripheral?
    private var writable: CBCharacteristic?
    private var pending: Reply?
    private var deadline: Timer?
    private var queue = [(Data,Reply)]()
    private var connected = false
    private var firstMatch: CBPeripheral?
    private var selection: Timer?
    var event: ((String,Any)->Void)?
    private let remembered = "preferredBand"
    var known: Bool { UserDefaults.standard.string(forKey:remembered) != nil }

    func connect(_ reply:@escaping Reply) {
        guard pending == nil, !connected else {reply(nil,"Connection already active.");return}
        pending = reply
        deadline = Timer.scheduledTimer(withTimeInterval:22,repeats:false){ [weak self] _ in
            self?.stop("GEN 20 did not respond. Disconnect Podsfine and Bluefy, then try again.")
        }
        if central == nil {central = CBCentralManager(delegate:self,queue:nil)}
        else if let c=central {centralManagerDidUpdateState(c)}
    }
    func centralManagerDidUpdateState(_ central:CBCentralManager) {
        switch central.state {
        case .poweredOn:
            guard pending != nil, device == nil else {return}
            if let saved=UserDefaults.standard.string(forKey:remembered), let id=UUID(uuidString:saved),
               let p=central.retrievePeripherals(withIdentifiers:[id]).first {start(p);return}
            central.scanForPeripherals(withServices:nil)
        case .unauthorized: stop("Allow Bluetooth for Stride in Settings.")
        case .poweredOff: stop("Turn on iPhone Bluetooth.")
        case .unsupported: stop("Bluetooth is unavailable.")
        default: break
        }
    }
    func centralManager(_ central:CBCentralManager,didDiscover peripheral:CBPeripheral,advertisementData:[String:Any],rssi RSSI:NSNumber) {
        guard pending != nil,device == nil else{return}
        let name=(advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? peripheral.name ?? ""
        guard name.trimmingCharacters(in:.whitespacesAndNewlines).uppercased().replacingOccurrences(of:" ",with:"").replacingOccurrences(of:"-",with:"")=="GEN20" else{return}
        if let first=firstMatch {
            if first.identifier != peripheral.identifier {stop("Multiple GEN 20 bands found. Move away from the other band and retry.")}
            return
        }
        firstMatch=peripheral
        selection=Timer.scheduledTimer(withTimeInterval:1.5,repeats:false){[weak self] _ in
            guard let self,let p=self.firstMatch,self.pending != nil else{return}
            self.start(p)
        }
    }
    private func start(_ p:CBPeripheral){
        central?.stopScan()
        device=p;p.delegate=self
        central?.connect(p)
    }
    func centralManager(_ central:CBCentralManager,didConnect p:CBPeripheral){
        guard p===device else{return}
        p.discoverServices([service,battery])
    }
    func centralManager(_ central:CBCentralManager,didFailToConnect p:CBPeripheral,error:Error?){
        if p===device {stop(error?.localizedDescription ?? "Could not connect.")}
    }
    func centralManager(_ central:CBCentralManager,didDisconnectPeripheral p:CBPeripheral,error:Error?){
        if p===device {stop("GEN 20 disconnected.")}
    }
    func peripheral(_ p:CBPeripheral,didDiscoverServices error:Error?){
        guard let s=p.services?.first(where:{$0.uuid==service}) else {stop("GEN 20 service 18AC missing.");return}
        if let b=p.services?.first(where:{$0.uuid==battery}){p.discoverCharacteristics([level],for:b)}
        p.discoverCharacteristics([rx,tx],for:s)
    }
    func peripheral(_ p:CBPeripheral,didDiscoverCharacteristicsFor s:CBService,error:Error?){
        if s.uuid==battery {
            if let c=s.characteristics?.first(where:{$0.uuid==level}),c.properties.contains(.read){p.readValue(for:c)}
            return
        }
        guard let input=s.characteristics?.first(where:{$0.uuid==rx}),input.properties.contains(.notify),
              let output=s.characteristics?.first(where:{$0.uuid==tx}),output.properties.contains(.writeWithoutResponse)
        else {stop("GEN 20 Bluetooth channels unavailable.");return}
        writable=output;p.setNotifyValue(true,for:input)
    }
    func peripheral(_ p:CBPeripheral,didUpdateNotificationStateFor c:CBCharacteristic,error:Error?){
        guard c.uuid==rx,c.isNotifying,error==nil else {stop("Could not enable notifications.");return}
        deadline?.invalidate()
        connected=true
        UserDefaults.standard.set(p.identifier.uuidString,forKey:remembered)
        let reply=pending;pending=nil;reply?(true,nil)
    }
    func peripheral(_ p:CBPeripheral,didUpdateValueFor c:CBCharacteristic,error:Error?){
        guard let data=c.value,error==nil else{return}
        if c.uuid==rx {event?("packet",data.base64EncodedString())}
        if c.uuid==level,let value=data.first,value<=100 {event?("battery",Int(value))}
    }
    func write(_ data:Data,reply:@escaping Reply){
        guard connected, !data.isEmpty, data.count<=20,queue.count<100 else {reply(nil,"Band unavailable or invalid write.");return}
        queue.append((data,reply));drain()
    }
    private func drain(){
        guard let p=device,let c=writable else{return}
        while p.canSendWriteWithoutResponse && !queue.isEmpty{
            let (d,reply)=queue.removeFirst()
            p.writeValue(d,for:c,type:.withoutResponse);reply(true,nil)
        }
    }
    func peripheralIsReady(toSendWriteWithoutResponse peripheral:CBPeripheral){drain()}
    func forget(){UserDefaults.standard.removeObject(forKey:remembered);stop("Forgot band.")}
    func stop(_ reason:String){
        deadline?.invalidate();selection?.invalidate();firstMatch=nil
        if central?.state == .poweredOn {central?.stopScan()}
        let p=device;device=nil;writable=nil;p?.delegate=nil
        if let p, p.state != .disconnected {central?.cancelPeripheralConnection(p)}
        let reply=pending;pending=nil;reply?(nil,reason)
        for (_,r) in queue {r(nil,reason)};queue.removeAll()
        if connected {connected=false;event?("disconnected",reason)}
    }
}
