import WidgetKit
import SwiftUI
import ActivityKit

let mint=Color(red:0.80,green:0.98,blue:0.48)
let forest=Color(red:0.06,green:0.22,blue:0.19)
func route(_ tab:String)->URL {URL(string:"stridegen20://"+tab)!}
struct Moment:TimelineEntry { let date:Date }
struct Clock:TimelineProvider {
    func placeholder(in context:Context)->Moment{Moment(date:Date())}
    func getSnapshot(in context:Context,completion:@escaping (Moment)->Void){completion(Moment(date:Date()))}
    func getTimeline(in context:Context,completion:@escaping (Timeline<Moment>)->Void){
        let now=Date()
        let first=Date(timeIntervalSince1970:floor(now.timeIntervalSince1970/900)*900)
        completion(Timeline(entries:(0..<96).map{Moment(date:first.addingTimeInterval(Double($0)*900))},policy:.atEnd))
    }
}
extension View {
    @ViewBuilder func forestBackground()->some View{
        if #available(iOSApplicationExtension 17.0,*) {self.containerBackground(for:.widget){forest}}
        else{self.padding(12).background(forest)}
    }
}
struct DialView: View {
    let date: Date
    @Environment(\.widgetFamily) var family
    var body:some View {
        let c=Calendar.current.dateComponents([.hour,.minute],from:date)
        let fraction=Double((c.hour ?? 0)*60+(c.minute ?? 0))/1440
        if family == .accessoryCircular {
            Gauge(value:fraction){Image(systemName:"sun.max")} currentValueLabel:{Text(date,format:.dateTime.day())}.gaugeStyle(.accessoryCircular).widgetURL(route("home"))
        }else{
            VStack(alignment:.leading,spacing:6){
                Label("Stride",systemImage:"waveform.path.ecg").font(.headline).foregroundStyle(mint)
                Spacer()
                Text(date,format:.dateTime.weekday(.wide)).font(.title3.bold()).lineLimit(1).minimumScaleFactor(0.6)
                ProgressView(value:fraction).tint(mint)
                Text("Day elapsed").font(.caption)
            }.foregroundColor(.white).frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.leading).forestBackground().widgetURL(route("home"))
        }
    }
}
struct Dial:Widget {
    var body:some WidgetConfiguration{
        StaticConfiguration(kind:"StrideDial",provider:Clock()){DialView(date:$0.date)}
        .configurationDisplayName("Day dial").description("Time through your day. Open Today.").supportedFamilies([.systemSmall,.accessoryCircular])
    }
}
struct Shortcuts:Widget {
    var body:some WidgetConfiguration{
        StaticConfiguration(kind:"StrideQuick",provider:Clock()){_ in
            VStack(alignment:.leading){
                Label("Stride",systemImage:"waveform.path.ecg").font(.headline).foregroundColor(mint)
                HStack{
                    ForEach(0..<4,id:\.self){i in
                        Link(destination:route(["train","rest","trends","settings"][i])){
                            VStack(spacing:8){
                                Image(systemName:["figure.run","moon.stars.fill","chart.bar.fill","gearshape.fill"][i]).font(.title2)
                                Text(["Train","Sleep","History","Band"][i]).font(.caption.bold())
                            }.frame(maxWidth:.infinity,maxHeight:.infinity).background(Color.white.opacity(0.12),in:RoundedRectangle(cornerRadius:15))
                        }
                    }
                }.foregroundColor(.white)
            }.forestBackground()
        }.configurationDisplayName("Quick launch").description("Open a Stride tool with one tap.").supportedFamilies([.systemMedium])
    }
}
struct LiveTimer:Widget {
    func timer(_ state:StrideSession.ContentState)->some View{
        Group {
            if state.running {Text(state.start,style:.timer)}
            else {Text("Paused · "+String(state.elapsed/60)+"m")}
        }.monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
    }
    var body:some WidgetConfiguration{
        ActivityConfiguration(for:StrideSession.self){context in
            HStack{
                Label("Stride · "+context.attributes.title,systemImage:"stopwatch.fill")
                Spacer()
                timer(context.state).multilineTextAlignment(.trailing)
            }.font(.title3.bold()).padding().foregroundColor(mint).activityBackgroundTint(forest).widgetURL(route("train"))
        }dynamicIsland:{context in
            DynamicIsland{
                DynamicIslandExpandedRegion(.leading){Text(context.attributes.title)}
                DynamicIslandExpandedRegion(.trailing){timer(context.state)}
            }compactLeading:{Image(systemName:"stopwatch.fill").foregroundColor(mint)}
            compactTrailing:{timer(context.state).frame(width:62)}
            minimal:{Image(systemName:"stopwatch.fill")}
            .widgetURL(route("train"))
        }
    }
}
@main struct StrideWidgets:WidgetBundle{
    var body:some Widget {Dial();Shortcuts();LiveTimer()}
}
